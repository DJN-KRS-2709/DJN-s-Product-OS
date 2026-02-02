const { spawn } = require('child_process');
const path = require('path');
const http = require('http');
const os = require('os');
const { execSync } = require('child_process');

// Find the system node executable
function findNodePath() {
  const fs = require('fs');
  const homedir = os.homedir();

  // Check common paths first (faster than exec)
  const fallbacks = [
    '/usr/local/bin/node',
    '/opt/homebrew/bin/node',
    '/usr/bin/node',
    // NVM paths
    `${homedir}/.nvm/versions/node/v25.1.0/bin/node`,
    `${homedir}/.nvm/versions/node/v22.0.0/bin/node`,
    `${homedir}/.nvm/versions/node/v20.0.0/bin/node`,
  ];

  for (const p of fallbacks) {
    try {
      fs.accessSync(p, fs.constants.X_OK);
      return p;
    } catch (e) {}
  }

  // Try to find via shell (may not work in sandboxed apps)
  try {
    const nodePath = execSync('/bin/bash -l -c "which node"', { encoding: 'utf8' }).trim();
    if (nodePath && fs.existsSync(nodePath)) return nodePath;
  } catch (e) {}

  // Try to find any nvm node version
  try {
    const nvmDir = `${homedir}/.nvm/versions/node`;
    if (fs.existsSync(nvmDir)) {
      const versions = fs.readdirSync(nvmDir).sort().reverse();
      for (const v of versions) {
        const nodePath = `${nvmDir}/${v}/bin/node`;
        try {
          fs.accessSync(nodePath, fs.constants.X_OK);
          return nodePath;
        } catch (e) {}
      }
    }
  } catch (e) {}

  return 'node'; // Last resort
}

class ServerManager {
  constructor(options = {}) {
    this.port = options.port || 3001;
    this.serverPath = options.serverPath || path.join(__dirname, '../../server.js');
    this.workspaceRoot = options.workspaceRoot || path.join(os.homedir(), 'workspace');
    this.serverProcess = null;
    this.isReady = false;
    this.startTime = null;
    this.restartCount = 0;
    this.maxRestarts = 3;
    this.restartDelay = 2000;
    this.healthCheckInterval = null;
    this.nodePath = findNodePath();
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
      console.log(`Starting server from: ${this.serverPath}`);
      console.log(`Using node: ${this.nodePath}`);
      console.log(`Workspace root: ${this.workspaceRoot || 'not set'}`);

      // Set NODE_ENV to production if running from app bundle (packaged app)
      const isPackaged = this.serverPath.includes('.app/Contents/Resources');
      const env = {
        ...process.env,
        PORT: this.port,
        ELECTRON_MODE: 'true',
        NODE_ENV: isPackaged ? 'production' : (process.env.NODE_ENV || 'development')
      };

      if (this.workspaceRoot) {
        env.WORKSPACE_ROOT = this.workspaceRoot;
      }

      console.log(`Environment: NODE_ENV=${env.NODE_ENV}, ELECTRON_MODE=${env.ELECTRON_MODE}`);

      // Use spawn with system node instead of fork (fork uses Electron's node in packaged apps)
      this.serverProcess = spawn(this.nodePath, [this.serverPath], {
        env,
        stdio: ['pipe', 'pipe', 'pipe'],
        cwd: this.workspaceRoot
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
