CREATE TABLE history_transfer (
    id SERIAL PRIMARY KEY,
    user_id INT NOT NULL REFERENCES users(id),
    device_id INT NOT NULL REFERENCES devices(id),
    hashed_transfer_code VARCHAR(255) NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    expires_at TIMESTAMP NOT NULL,
    constraint check_expires CHECK (expires_at > created_at),
    constraint only_one_code_per_user_device UNIQUE (user_id, device_id)
);
CREATE INDEX idx_history_transfer_user_id ON history_transfer(user_id, device_id, hashed_transfer_code);