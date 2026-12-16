# Use the official Bun image
FROM oven/bun:1.2

# Set working directory
WORKDIR /app

# Copy package files
COPY package.json bun.lock ./

# Install dependencies
RUN bun install --frozen-lockfile

# Copy source code
COPY . .

# Expose port 3000
EXPOSE 3000

# Run the server
CMD ["bun", "server.ts"]

# Updated for new build