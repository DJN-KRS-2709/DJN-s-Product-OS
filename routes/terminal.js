const WebSocket = require('ws');
const pty = require('node-pty');
const fs = require('fs');
const { PORT, WORKSPACE_ROOT } = require('../lib/shared');

module.exports = function(server, { isDev, isElectron, token } = {}) {
  const wss = new WebSocket.Server({ noServer: true });

  // Handle WebSocket upgrade for /terminal path
  server.on('upgrade', (request, socket, head) => {
    const url = new URL(request.url, `http://localhost:${PORT}`);

    if (url.pathname === '/terminal') {
      // Authenticate WebSocket connections in non-dev mode
      if (!isDev && !isElectron) {
        const authHeader = request.headers.authorization;
        const reqToken = authHeader && authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;
        if (!token || reqToken !== token) {
          socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
          socket.destroy();
          return;
        }
      }
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request);
      });
    } else {
      socket.destroy();
    }
  });

  // Terminal session counter for unique workspace directories
  let terminalSessionId = 0;

  // Handle terminal WebSocket connections
  wss.on('connection', async (ws) => {
    const sessionId = ++terminalSessionId;
    const workingDir = WORKSPACE_ROOT;

    // Determine shell - prefer zsh on macOS, fall back to bash
    let shell = process.env.SHELL;
    if (!shell) {
      // Try common shell paths
      for (const s of ['/bin/zsh', '/bin/bash', '/bin/sh']) {
        if (fs.existsSync(s)) {
          shell = s;
          break;
        }
      }
    }
    shell = shell || '/bin/sh';

    // Ensure PATH includes standard directories (important for ELECTRON_RUN_AS_NODE)
    const basePath = '/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin';
    const homePath = process.env.HOME ? `${process.env.HOME}/.local/bin` : '';
    const nvmPath = process.env.HOME ? `${process.env.HOME}/.nvm/versions/node` : '';
    const brewPath = '/opt/homebrew/bin';
    const currentPath = process.env.PATH || '';
    const fullPath = [brewPath, homePath, currentPath, basePath].filter(Boolean).join(':');

    console.log(`[Terminal ${sessionId}] Starting shell: ${shell}, cwd: ${workingDir}`);

    // Spawn PTY process with try-catch for better error handling
    let ptyProcess;
    try {
      ptyProcess = pty.spawn(shell, [], {
      name: 'xterm-256color',
      cols: 80,
      rows: 24,
      cwd: workingDir,
      env: {
        ...process.env,
        CLAUDECODE: undefined, // Unset to allow Claude Code to run inside the embedded terminal
        PATH: fullPath,
        TERM: 'xterm-256color',
        SHELL: shell,
        HOME: process.env.HOME || '/Users/' + (process.env.USER || 'user'),
        USER: process.env.USER || 'user',
        // Set Google Application Default Credentials for Vertex AI
        GOOGLE_APPLICATION_CREDENTIALS: process.env.GOOGLE_APPLICATION_CREDENTIALS || `${process.env.HOME}/.config/gcloud/application_default_credentials.json`,
        // Set ANTHROPIC_API_KEY if available for Claude CLI
        ...(process.env.ANTHROPIC_API_KEY ? { ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY } : {})
      }
    });
    } catch (spawnError) {
      console.error(`[Terminal ${sessionId}] Failed to spawn PTY:`, spawnError.message);
      console.error(`[Terminal ${sessionId}] Shell: ${shell}, CWD: ${workingDir}`);
      console.error(`[Terminal ${sessionId}] ELECTRON_RUN_AS_NODE: ${process.env.ELECTRON_RUN_AS_NODE}`);

      // Provide specific error messages based on the error type
      let errorType = 'unknown';
      let errorMessage = spawnError.message;
      let hint = null;

      if (spawnError.message.includes('ENOENT') || spawnError.message.includes('spawn')) {
        if (spawnError.message.includes(shell)) {
          errorType = 'shell_not_found';
          errorMessage = `Shell not found: ${shell}`;
          hint = 'The configured shell does not exist. Try setting SHELL environment variable to /bin/bash or /bin/zsh.';
        } else if (spawnError.message.includes('posix_spawnp')) {
          errorType = 'spawn_helper_failed';
          errorMessage = 'Terminal spawn helper failed';
          hint = 'This is often caused by node-pty path issues in packaged apps. Check that app.asar.unpacked contains node-pty.';
        } else {
          errorType = 'spawn_failed';
          hint = 'Could not spawn the terminal process. Check system permissions.';
        }
      } else if (spawnError.message.includes('EACCES') || spawnError.message.includes('permission')) {
        errorType = 'permission_denied';
        errorMessage = 'Permission denied';
        hint = `Cannot execute shell at ${shell}. Check file permissions.`;
      } else if (spawnError.message.includes('ENOTDIR') || spawnError.message.includes('not a directory')) {
        errorType = 'invalid_directory';
        errorMessage = `Working directory not accessible: ${workingDir}`;
        hint = 'The workspace directory does not exist or is not accessible.';
      }

      ws.send(JSON.stringify({
        type: 'error',
        errorType,
        error: errorMessage,
        hint,
        shell,
        cwd: workingDir
      }));
      ws.close();
      return;
    }

    console.log(`[Session ${sessionId}] Terminal started (PID: ${ptyProcess.pid}, cwd: ${workingDir})`);

    // Note: Claude CLI auto-start is handled by the client when opening via tasks/prepare
    // The client sends startupCommand='claude' which is more reliable

    // Send PTY output to WebSocket
    ptyProcess.onData((data) => {
      try {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(data);
        }
      } catch (e) {
        console.error('Error sending data to WebSocket:', e);
      }
    });

    // Handle PTY exit
    ptyProcess.onExit(({ exitCode, signal }) => {
      console.log(`[Session ${sessionId}] Terminal ended (exit: ${exitCode}, signal: ${signal})`);
      if (ws.readyState === WebSocket.OPEN) {
        ws.close();
      }
    });

    // Handle WebSocket messages
    ws.on('message', (message) => {
      try {
        const msg = JSON.parse(message.toString());

        if (msg.type === 'input') {
          ptyProcess.write(msg.data);
        } else if (msg.type === 'resize' && msg.cols && msg.rows) {
          ptyProcess.resize(msg.cols, msg.rows);
        }
        // Ignore other message types silently
      } catch (e) {
        // If not JSON, treat as raw input (fallback)
        ptyProcess.write(message.toString());
      }
    });

    // Clean up on WebSocket close
    ws.on('close', () => {
      console.log(`[Session ${sessionId}] WebSocket closed, killing PTY`);
      ptyProcess.kill();
    });

    // Handle WebSocket errors
    ws.on('error', (err) => {
      console.error(`[Session ${sessionId}] WebSocket error:`, err);
      ptyProcess.kill();
    });
  });
};
