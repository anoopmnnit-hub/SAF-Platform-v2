# ── BUILD STAGE ──────────────────────────────────────────────────────────────
FROM node:22-alpine AS builder

WORKDIR /app

# Copy dependency files and install them
COPY package.json package-lock.json ./
RUN npm ci

# Copy source code
COPY . .

# Set build-time environment variables
# In a real production CI/CD, these would be passed via --build-arg
ARG VITE_API_BASE_URL
ENV VITE_API_BASE_URL=$VITE_API_BASE_URL

# Build the production application
RUN npm run build

# ── RUNTIME STAGE ────────────────────────────────────────────────────────────
FROM nginx:stable-alpine

# Copy custom nginx configuration
COPY nginx.conf /etc/nginx/conf.d/default.conf

# Copy build output from the builder stage
COPY --from=builder /app/dist /usr/share/nginx/html

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]
