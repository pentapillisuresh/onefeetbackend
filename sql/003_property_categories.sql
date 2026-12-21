CREATE TABLE IF NOT EXISTS property_categories (
    code VARCHAR(64)
        CHARACTER SET ascii
        COLLATE ascii_bin
        PRIMARY KEY,

    name VARCHAR(100) NOT NULL UNIQUE,

    kind ENUM(
        'plot',
        'flat',
        'individual',
        'other'
    ) NOT NULL DEFAULT 'other'

) ENGINE=InnoDB;


ALTER TABLE property_categories
MODIFY COLUMN kind ENUM(
    'plot',
    'flat',
    'individual',
    'other'
) NOT NULL DEFAULT 'other';


INSERT IGNORE INTO property_categories (
    code,
    name,
    kind
)
VALUES
    ('plot', 'Plots', 'plot'),
    ('flat', 'Flats', 'flat'),
    ('individual', 'Individual House', 'individual');


ALTER TABLE ventures
MODIFY COLUMN category VARCHAR(64)
CHARACTER SET ascii
COLLATE ascii_bin
NOT NULL DEFAULT 'plot';