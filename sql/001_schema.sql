CREATE TABLE IF NOT EXISTS users (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, company_id BIGINT UNSIGNED NULL,
 role ENUM('super_admin','company_admin','company_staff','customer') NOT NULL,
 name VARCHAR(160) NOT NULL, email VARCHAR(190) NOT NULL UNIQUE,
 phone VARCHAR(35) NULL, password_hash VARCHAR(255) NOT NULL,
 status ENUM('active','disabled') NOT NULL DEFAULT 'active',
 created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
 updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
 INDEX idx_users_company(company_id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS companies (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, name VARCHAR(200) NOT NULL,
 slug VARCHAR(200) NOT NULL UNIQUE, email VARCHAR(190) NOT NULL,
 phone VARCHAR(35) NULL, website VARCHAR(255) NULL, address TEXT NULL,
 registration_no VARCHAR(100) NULL,
 status ENUM('pending','approved','rejected','suspended') NOT NULL DEFAULT 'pending',
 review_notes TEXT NULL, reviewed_by BIGINT UNSIGNED NULL, reviewed_at DATETIME NULL,
 created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
 updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
 INDEX idx_company_status(status)
) ENGINE=InnoDB;
ALTER TABLE users ADD CONSTRAINT fk_users_company FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE SET NULL;
CREATE TABLE IF NOT EXISTS ventures (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, company_id BIGINT UNSIGNED NOT NULL,
 name VARCHAR(200) NOT NULL, slug VARCHAR(220) NOT NULL UNIQUE,
 category ENUM('plot','flat','individual') NOT NULL DEFAULT 'plot',
 description TEXT NULL, state VARCHAR(120), district VARCHAR(120), city VARCHAR(120), locality VARCHAR(150), address TEXT NULL,
 latitude DECIMAL(11,8) NULL, longitude DECIMAL(11,8) NULL,
 area_acres DECIMAL(14,4) NULL, approval_type VARCHAR(80), approval_number VARCHAR(120), rera_number VARCHAR(120),
 starting_price DECIMAL(16,2) NULL, amenities JSON NULL,
 submission_status ENUM('draft','submitted','needs_changes','approved','rejected') NOT NULL DEFAULT 'draft',
 publication_status ENUM('unpublished','published','archived') NOT NULL DEFAULT 'unpublished',
 layout_status ENUM('not_uploaded','uploaded','processing','needs_review','ready','failed') NOT NULL DEFAULT 'not_uploaded',
 published_at DATETIME NULL, review_notes TEXT NULL, reviewed_by BIGINT UNSIGNED NULL,
 created_by BIGINT UNSIGNED NOT NULL,
 created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
 updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
 FOREIGN KEY (company_id) REFERENCES companies(id), INDEX idx_ventures_company(company_id),
 INDEX idx_ventures_public(publication_status,submission_status), INDEX idx_ventures_geo(latitude,longitude)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS layout_versions (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, venture_id BIGINT UNSIGNED NOT NULL,
 version_no INT NOT NULL, status ENUM('draft','review','published','rejected') NOT NULL DEFAULT 'draft',
 source_file_id BIGINT UNSIGNED NULL, boundary_geojson JSON NULL,
 alignment_metadata JSON NULL, notes TEXT NULL, created_by BIGINT UNSIGNED NOT NULL,
 published_at DATETIME NULL, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
 UNIQUE KEY ux_layout_version(venture_id,version_no), FOREIGN KEY (venture_id) REFERENCES ventures(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS plots (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, venture_id BIGINT UNSIGNED NOT NULL,
 layout_version_id BIGINT UNSIGNED NULL, plot_number VARCHAR(70) NOT NULL,
 area_sq_yards DECIMAL(13,2) NULL, facing VARCHAR(35) NULL,
 price_per_sq_yard DECIMAL(16,2) NULL, total_price DECIMAL(17,2) NULL,
 status ENUM('available','held','booked','sold','blocked') NOT NULL DEFAULT 'available',
 geometry_geojson JSON NULL, label_lat DECIMAL(11,8) NULL, label_lng DECIMAL(11,8) NULL,
 is_active BOOLEAN NOT NULL DEFAULT TRUE,
 created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
 updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
 UNIQUE KEY ux_venture_plot(venture_id,plot_number), INDEX idx_plots_status(venture_id,status),
 FOREIGN KEY (venture_id) REFERENCES ventures(id), FOREIGN KEY (layout_version_id) REFERENCES layout_versions(id) ON DELETE SET NULL
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS documents (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, company_id BIGINT UNSIGNED NOT NULL, venture_id BIGINT UNSIGNED NULL,
 layout_version_id BIGINT UNSIGNED NULL,
 kind ENUM('brochure','approval','cad','plot_inventory','photo','company_proof','other') NOT NULL,
 original_name VARCHAR(255) NOT NULL, storage_name VARCHAR(255) NOT NULL,
 mime_type VARCHAR(140) NOT NULL, size_bytes BIGINT UNSIGNED NOT NULL,
 visibility ENUM('private','public') NOT NULL DEFAULT 'private',
 uploaded_by BIGINT UNSIGNED NOT NULL, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY (company_id) REFERENCES companies(id), FOREIGN KEY (venture_id) REFERENCES ventures(id),
 INDEX idx_doc_venture(venture_id), INDEX idx_doc_company(company_id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS cad_import_jobs (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, venture_id BIGINT UNSIGNED NOT NULL,
 document_id BIGINT UNSIGNED NOT NULL, layout_version_id BIGINT UNSIGNED NULL,
 status ENUM('uploaded','queued','processing','needs_review','completed','failed') NOT NULL DEFAULT 'uploaded',
 report_json JSON NULL, error_message TEXT NULL, created_by BIGINT UNSIGNED NOT NULL,
 created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
 FOREIGN KEY (venture_id) REFERENCES ventures(id), FOREIGN KEY (document_id) REFERENCES documents(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS enquiries (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, venture_id BIGINT UNSIGNED NOT NULL,
 plot_id BIGINT UNSIGNED NULL, customer_id BIGINT UNSIGNED NULL,
 name VARCHAR(160) NOT NULL, email VARCHAR(190) NULL, phone VARCHAR(35) NOT NULL,
 message TEXT NULL, status ENUM('new','contacted','visit_scheduled','negotiating','converted','closed') NOT NULL DEFAULT 'new',
 notes TEXT NULL, assigned_to BIGINT UNSIGNED NULL,
 created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
 FOREIGN KEY (venture_id) REFERENCES ventures(id), FOREIGN KEY (plot_id) REFERENCES plots(id),
 INDEX idx_enquiries_venture(venture_id,status)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS site_visits (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, enquiry_id BIGINT UNSIGNED NULL,
 venture_id BIGINT UNSIGNED NOT NULL, plot_id BIGINT UNSIGNED NULL,
 customer_id BIGINT UNSIGNED NULL, name VARCHAR(160) NOT NULL, phone VARCHAR(35) NOT NULL,
 requested_at DATETIME NOT NULL, status ENUM('requested','confirmed','completed','cancelled') NOT NULL DEFAULT 'requested',
 notes TEXT NULL, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY (venture_id) REFERENCES ventures(id), FOREIGN KEY (plot_id) REFERENCES plots(id), FOREIGN KEY (enquiry_id) REFERENCES enquiries(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS bookings (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, plot_id BIGINT UNSIGNED NOT NULL, venture_id BIGINT UNSIGNED NOT NULL,
 customer_id BIGINT UNSIGNED NULL, name VARCHAR(160) NOT NULL, phone VARCHAR(35) NOT NULL,
 status ENUM('held','booked','cancelled','expired','sold') NOT NULL DEFAULT 'held',
 hold_expires_at DATETIME NULL, confirmed_by BIGINT UNSIGNED NULL, notes TEXT NULL,
 created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
 FOREIGN KEY (venture_id) REFERENCES ventures(id), FOREIGN KEY (plot_id) REFERENCES plots(id),
 INDEX idx_booking_status(plot_id,status,hold_expires_at)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS favourites (
 user_id BIGINT UNSIGNED NOT NULL, venture_id BIGINT UNSIGNED NOT NULL,
 plot_id BIGINT UNSIGNED NOT NULL DEFAULT 0,
 created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(user_id,venture_id,plot_id), FOREIGN KEY (user_id) REFERENCES users(id),
 FOREIGN KEY (venture_id) REFERENCES ventures(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS notifications (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, user_id BIGINT UNSIGNED NOT NULL,
 kind VARCHAR(80) NOT NULL, title VARCHAR(200) NOT NULL, body TEXT NULL, related_id BIGINT UNSIGNED NULL,
 is_read BOOLEAN NOT NULL DEFAULT FALSE, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY (user_id) REFERENCES users(id), INDEX idx_notify_user(user_id,is_read)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS audit_logs (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, actor_id BIGINT UNSIGNED NULL,
 action VARCHAR(90) NOT NULL, entity_type VARCHAR(80) NOT NULL, entity_id BIGINT UNSIGNED NULL,
 before_json JSON NULL, after_json JSON NULL, ip VARCHAR(64) NULL,
 created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
 INDEX idx_audit_entity(entity_type,entity_id), INDEX idx_audit_actor(actor_id)
) ENGINE=InnoDB;
