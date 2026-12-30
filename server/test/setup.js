if (process.env.TEST_DATABASE_URL) {
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
}
process.env.NODE_ENV = 'test';
process.env.UNIVERSAL_TX_ENABLED = '1';
process.env.POL_MOCK_ENABLED = '1';
