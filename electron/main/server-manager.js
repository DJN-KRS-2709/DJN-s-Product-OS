const { spawn } = require('child_process');
const path = require('path');
const http = require('http');
const os = require('os');

class ServerManager {
  constructor(options = {}) {
    this.port = options.port || 3001;
    this.serverPath = options.serverPath || this.getServerPath();
    this.workspaceRoot = options.workspaceRoot || path.join(os.homedir(), 'workspace');
    this.serverProcess = null;
    this.isReady = false;
    this.startTime = null;
    this.restartCount = 0;
    this.maxRestarts = 3;
    this.restartDelay = 2000;
    this.healthCheckInterval = null;
  }

  // Get server path, handling ASAR unpacking
  getServerPath() {
    const fs = require('fs');
    const defaultPath = path.join(__dirname, '../../server.js');

    // Check if we're running from an ASAR archive - use unpacked version
    if (defaultPath.includes('.asar')) {
      const unpackedPath = defaultPath.replace('.asar', '.asar.unpacked');
      console.log(`Using unpacked server path: ${unpackedPath}`);
      return unpackedPath;
    }

    return defaultPath;
  }

  // Check if a port is already in use
  async isPortInUse(port) {
    return new Promise((resolve) => {
      const net = require('net');
      const server = net.createServer();
      server.once('error', (err) => {
        if (err.code === 'EADDRINUSE') {
          resolve(true);
        } else {
          resolve(false);
        }
      });
      server.once('listening', () => {
        server.close();
        resolve(false);
      });
      server.listen(port);
    });
  }

  async start() {
    if (this.serverProcess) {
      console.log('Server already running');
      return;
    }

    // Check if port is already in use
    const portInUse = await this.isPortInUse(this.port);
    if (portInUse) {
      throw new Error(`Port ${this.port} is already in use. Please stop any running dev server first.`);
    }

    this.startTime = Date.now();
    this.isReady = false;

    return new Promise((resolve, reject) => {
      const fs = require('fs');

      console.log(`Starting server from: ${this.serverPath}`);
      console.log(`Using Electron's Node.js: ${process.execPath}`);
      console.log(`Workspace root: ${this.workspaceRoot || 'not set'}`);

      // Verify server script exists
      // Note: fs.existsSync works with ASAR paths in Electron
      if (!fs.existsSync(this.serverPath)) {
        const error = new Error(`Server script not found at: ${this.serverPath}`);
        console.error(error.message);
        return reject(error);
      }

      if (this.workspaceRoot && !fs.existsSync(this.workspaceRoot)) {
        console.warn(`Workspace root does not exist: ${this.workspaceRoot}, using homedir`);
        this.workspaceRoot = os.homedir();
      }
      console.log('Paths verified, forking server...');

      // Set NODE_ENV to production if running from app bundle (packaged app)
      const isPackaged = this.serverPath.includes('.app/Contents/Resources');
      const env = {
        ...process.env,
        PORT: this.port,
        ELECTRON_MODE: 'true',
        NODE_ENV: isPackaged ? 'production' : (process.env.NODE_ENV || 'development'),
        // Run Electron as pure Node.js
        ELECTRON_RUN_AS_NODE: '1'
      };

      if (this.workspaceRoot) {
        env.WORKSPACE_ROOT = this.workspaceRoot;
      }

      console.log(`Environment: NODE_ENV=${env.NODE_ENV}, ELECTRON_MODE=${env.ELECTRON_MODE}`);

      // Determine working directory - use workspace if it exists, otherwise app directory
      const cwd = (this.workspaceRoot && fs.existsSync(this.workspaceRoot))
        ? this.workspaceRoot
        : path.dirname(this.serverPath);
      console.log(`Using cwd: ${cwd}`);

      // Use spawn with Electron's executable running as Node.js
      // This ensures native modules (node-pty) are compatible with Electron's Node version
      this.serverProcess = spawn(process.execPath, [this.serverPath], {
        env,
        stdio: ['pipe', 'pipe', 'pipe'],
        cwd
      });

      // Handle stdout
      this.serverProcess.stdout.on('data', (data) => {
        const message = data.toString().trim();
        console.log('[Server]', message);

        // Detect server ready from log output
        if (message.includes('PM OS API running')) {
          this.handleServerReady(resolve);
        }
      });

      // Handle stderr
      this.serverProcess.stderr.on('data', (data) => {
        console.error('[Server Error]', data.toString().trim());
      });

      // Handle process errors
      this.serverProcess.on('error', (error) => {
        console.error('Failed to start server:', error);
        reject(error);
      });

      // Handle process exit
      this.serverProcess.on('exit', (code, signal) => {
        console.log(`Server exited with code: ${code}, signal: ${signal}`);
        this.serverProcess = null;
        this.isReady = false;
        this.stopHealthCheck();

        // Auto-restart if unexpected exit (but not if we're shutting down)
        if (code !== 0 && this.restartCount < this.maxRestarts) {
          console.log(`Attempting restart (${this.restartCount + 1}/${this.maxRestarts})...`);
          setTimeout(() => {
            this.restartCount++;
            this.start().catch(console.error);
          }, this.restartDelay);
        }
      });

      // Fallback: check health endpoint after timeout
      setTimeout(async () => {
        if (!this.isReady) {
          const healthy = await this.checkHealth();
          if (healthy) {
            this.handleServerReady(resolve);
          }
        }
      }, 5000);

      // Ultimate timeout
      setTimeout(() => {
        if (!this.isReady) {
          reject(new Error('Server failed to start within 15 seconds'));
        }
      }, 15000);
    });
  }

  handleServerReady(resolve) {
    if (!this.isReady) {
      this.isReady = true;
      const startupTime = Date.now() - this.startTime;
      console.log(`Server ready in ${startupTime}ms`);
      this.startHealthCheck();
      if (resolve) resolve();
    }
  }

  async checkHealth() {
    return new Promise((resolve) => {
      const req = http.request({
        hostname: 'localhost',
        port: this.port,
        path: '/api/health',
        method: 'GET',
        timeout: 2000
      }, (res) => {
        resolve(res.statusCode === 200);
      });

      req.on('error', () => resolve(false));
      req.on('timeout', () => {
        req.destroy();
        resolve(false);
      });

      req.end();
    });
  }

  startHealthCheck() {
    this.stopHealthCheck();
    this.healthCheckInterval = setInterval(async () => {
      if (this.serverProcess && this.isReady) {
        const healthy = await this.checkHealth();
        if (!healthy) {
          console.warn('Server health check failed');
          // Could trigger restart here if needed
        }
      }
    }, 30000); // Check every 30 seconds
  }

  stopHealthCheck() {
    if (this.healthCheckInterval) {
      clearInterval(this.healthCheckInterval);
      this.healthCheckInterval = null;
    }
  }

  stop() {
    this.stopHealthCheck();

    if (this.serverProcess) {
      console.log('Stopping server...');

      // Give server time to cleanup
      this.serverProcess.kill('SIGTERM');

      // Force kill after timeout
      setTimeout(() => {
        if (this.serverProcess) {
          console.log('Force killing server...');
          this.serverProcess.kill('SIGKILL');
        }
      }, 5000);

      this.serverProcess = null;
      this.isReady = false;
    }
  }

  restart() {
    console.log('Restarting server...');
    this.stop();
    setTimeout(() => {
      this.restartCount = 0;
      this.start().catch(console.error);
    }, 1000);
  }

  getStatus() {
    return {
      isRunning: !!this.serverProcess,
      isReady: this.isReady,
      port: this.port,
      uptime: this.startTime ? Date.now() - this.startTime : 0,
      restartCount: this.restartCount
    };
  }
}

module.exports = ServerManager;
