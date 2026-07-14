-- Setup Supabase Extensions
-- Enable required PostgreSQL extensions for multi-tenant AI chatbot

-- UUID generation
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- Cryptography functions
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- Vector similarity search (pgvector)
CREATE EXTENSION IF NOT EXISTS "vector";

-- Verify installations
DO $$
BEGIN
  RAISE NOTICE 'Installed extensions:';
END $$;

SELECT
  extname AS "Extension",
  extversion AS "Version"
FROM pg_extension
WHERE extname IN ('uuid-ossp', 'pgcrypto', 'vector')
ORDER BY extname;

-- Test vector operations
DO $$
DECLARE
  test_vector vector(768);
BEGIN
  -- Create a test vector
  test_vector := array_fill(0.1, ARRAY[768])::vector(768);

  -- Verify vector operations work
  IF test_vector IS NOT NULL THEN
    RAISE NOTICE '✓ Vector extension working correctly (768 dimensions)';
  ELSE
    RAISE EXCEPTION 'Vector extension test failed';
  END IF;
END $$;

RAISE NOTICE '✓ All extensions installed and verified';
