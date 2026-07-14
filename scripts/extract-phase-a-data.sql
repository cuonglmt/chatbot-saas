-- Extract Phase A Data from Existing Supabase Database
-- Connect to: jdsginzjqmgdbpqxgfsg.supabase.co
-- Top 20 customers with highest group counts

-- ============================================
-- Extract Top 20 Customers with All Groups
-- ============================================

WITH top_customers AS (
  SELECT
    khach_hang,
    customer,
    COUNT(*) as group_count,
    COUNT(DISTINCT id_jira) FILTER (WHERE id_jira IS NOT NULL) as jira_projects,
    COUNT(DISTINCT pic_id_jira) FILTER (WHERE pic_id_jira IS NOT NULL) as pic_count
  FROM ten_group_zalo_oa
  WHERE status = 'enabled'
    AND khach_hang IS NOT NULL
    AND customer IS NOT NULL
  GROUP BY khach_hang, customer
  ORDER BY group_count DESC
  LIMIT 20
),
grouped_data AS (
  SELECT
    g.group_id,
    g.name,
    g.group_link,
    g.group_description,
    g.status,
    g.he_thong,
    g.khach_hang,
    g.customer,
    g.id_jira,
    g.pic_name,
    g.pic_id_jira,
    tc.group_count as customer_total_groups,
    tc.jira_projects,
    tc.pic_count
  FROM ten_group_zalo_oa g
  JOIN top_customers tc ON g.khach_hang = tc.khach_hang
  WHERE g.status = 'enabled'
  ORDER BY tc.group_count DESC, g.khach_hang, g.name
)
SELECT
  json_agg(
    json_build_object(
      'group_id', group_id,
      'name', name,
      'group_link', group_link,
      'group_description', group_description,
      'status', status,
      'he_thong', he_thong,
      'khach_hang', khach_hang,
      'customer', customer,
      'id_jira', id_jira,
      'pic_name', pic_name,
      'pic_id_jira', pic_id_jira,
      'customer_total_groups', customer_total_groups,
      'jira_projects', jira_projects,
      'pic_count', pic_count
    )
    ORDER BY customer_total_groups DESC, khach_hang, name
  ) as phase_a_data
FROM grouped_data;

-- ============================================
-- Statistics Summary
-- ============================================

\echo ''
\echo '=== Phase A Extraction Summary ==='
\echo ''

WITH top_customers AS (
  SELECT
    khach_hang,
    customer,
    COUNT(*) as group_count
  FROM ten_group_zalo_oa
  WHERE status = 'enabled'
    AND khach_hang IS NOT NULL
    AND customer IS NOT NULL
  GROUP BY khach_hang, customer
  ORDER BY group_count DESC
  LIMIT 20
)
SELECT
  COUNT(DISTINCT tc.khach_hang) as total_customers,
  SUM(tc.group_count) as total_groups,
  ROUND(AVG(tc.group_count), 2) as avg_groups_per_customer,
  MAX(tc.group_count) as max_groups,
  MIN(tc.group_count) as min_groups
FROM top_customers tc;

\echo ''
\echo 'Top 20 Customers:'
\echo ''

WITH top_customers AS (
  SELECT
    khach_hang,
    customer,
    COUNT(*) as group_count,
    string_agg(DISTINCT he_thong, ', ') as systems
  FROM ten_group_zalo_oa
  WHERE status = 'enabled'
    AND khach_hang IS NOT NULL
    AND customer IS NOT NULL
  GROUP BY khach_hang, customer
  ORDER BY group_count DESC
  LIMIT 20
)
SELECT
  ROW_NUMBER() OVER (ORDER BY group_count DESC) as rank,
  khach_hang as customer_name,
  customer as slug,
  group_count as groups,
  systems
FROM top_customers;

\echo ''
\echo 'Save the JSON output above to: data/phase-a-extract.json'
\echo ''

-- ============================================
-- Usage Instructions
-- ============================================

/*
To extract data:

1. Connect to existing Supabase:
   psql "postgresql://postgres:[PASSWORD]@db.jdsginzjqmgdbpqxgfsg.supabase.co:5432/postgres"

2. Run this script and save JSON:
   \o data/phase-a-extract.json
   \i scripts/extract-phase-a-data.sql
   \o

3. Or use curl with REST API:
   curl "https://jdsginzjqmgdbpqxgfsg.supabase.co/rest/v1/rpc/extract_phase_a" \
     -H "apikey: [SERVICE_ROLE_KEY]" \
     -H "Authorization: Bearer [SERVICE_ROLE_KEY]" \
     > data/phase-a-extract.json

Expected output:
- 20 customers (organizations)
- ~105 groups (departments)
- JSON array with all group data
*/
