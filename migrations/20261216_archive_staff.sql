SET @column_exists = (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'users'
    AND COLUMN_NAME = 'archived_at'
);
SET @ddl = IF(
  @column_exists = 0,
  'ALTER TABLE users ADD COLUMN archived_at TIMESTAMP(3) NULL AFTER is_active',
  'DO 0'
);
PREPARE add_staff_archived_at FROM @ddl;
EXECUTE add_staff_archived_at;
DEALLOCATE PREPARE add_staff_archived_at;

SET @column_exists = (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'users'
    AND COLUMN_NAME = 'archived_was_active'
);
SET @ddl = IF(
  @column_exists = 0,
  'ALTER TABLE users ADD COLUMN archived_was_active BOOLEAN NULL AFTER archived_at',
  'DO 0'
);
PREPARE add_staff_archived_was_active FROM @ddl;
EXECUTE add_staff_archived_was_active;
DEALLOCATE PREPARE add_staff_archived_was_active;

CREATE OR REPLACE VIEW staff_profiles AS
  SELECT id, full_name, staff_code, hourly_rate, is_active, archived_at, created_at FROM users;
