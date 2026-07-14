-- Initialize PostgreSQL database with pgvector extension
-- This script runs automatically when the container is first created

-- Enable pgvector extension
CREATE EXTENSION IF NOT EXISTS vector;

-- Enable uuid-ossp for UUID generation
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- Enable pg_trgm for text search
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- Set timezone
SET timezone = 'UTC';

-- Create initial database user (if needed)
-- Already created via POSTGRES_USER env variable

-- Log success
DO $$
BEGIN
  RAISE NOTICE 'Database initialized successfully with pgvector extension';
END $$;
