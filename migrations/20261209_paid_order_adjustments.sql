CREATE TABLE IF NOT EXISTS order_payment_adjustments (
  id CHAR(36) NOT NULL PRIMARY KEY,
  order_id CHAR(36) NOT NULL,
  employee_id CHAR(36) NOT NULL,
  adjustment_type ENUM('EDIT','VOID_REFUND') NOT NULL,
  amount_delta DECIMAL(10,2) NOT NULL,
  payment_method ENUM('CASH','GCASH') NOT NULL,
  reference VARCHAR(13) NULL,
  reason VARCHAR(240) NOT NULL,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  CONSTRAINT order_payment_adjustments_order_fk FOREIGN KEY (order_id) REFERENCES orders(id),
  CONSTRAINT order_payment_adjustments_employee_fk FOREIGN KEY (employee_id) REFERENCES users(id),
  INDEX order_payment_adjustments_order_created_idx (order_id, created_at)
) ENGINE=InnoDB;
