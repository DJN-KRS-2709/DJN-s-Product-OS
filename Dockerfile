# Product OS - App Engine Flexible Dockerfile
# Supports node-pty for terminal, git for repo cloning, and Claude CLI

FROM node:20-slim

# Install system dependencies for node-pty and git
RUN apt-get update && apt-get install -y \
    git \
    python3 \
    make \
    g++ \
    bash \
    && rm -rf /var/lib/apt/lists/*

# Install Claude CLI globally
RUN npm install -g @anthropic-ai/claude-code

# Set working directory
WORKDIR /app

# Copy package files first for better caching
COPY package*.json ./

# Install dependencies (node-pty requires native compilation)
RUN npm install --legacy-peer-deps

# Copy application code
COPY . .

# Build the frontend
RUN npm run build

# Set production environment
ENV NODE_ENV=production
ENV PORT=8080

# Expose the port App Engine expects
EXPOSE 8080

# Start the server
CMD ["node", "server.js"]
