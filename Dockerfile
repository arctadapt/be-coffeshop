# Use official Node.js image
FROM node:22-alpine

# Set working directory
WORKDIR /coffee_shop

# Copy package.json and package-lock.json
COPY package*.json ./

# Install dependencies
RUN npm install

# Copy the rest of the application
COPY . .

# Expose the application port
EXPOSE 3000

# Start the application
CMD ["node", "server.js"]
