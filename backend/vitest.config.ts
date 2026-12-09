import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    fileParallelism: false,
    testTimeout: 20_000,
    env: {
      NODE_ENV: 'test',
      // Tests wipe this database. Point TEST_DATABASE_URL at a throwaway schema only.
      DATABASE_URL: process.env.TEST_DATABASE_URL || 'mysql://church:church_dev_pw@127.0.0.1:3306/church_test',
      JWT_SECRET: 'test-jwt-secret-test-jwt-secret-0000',
      QR_ENCRYPTION_KEY: 'test-qr-key-test-qr-key-test-qr-key-0000',
      FRONTEND_URL: 'http://localhost:5173',
    },
  },
});
