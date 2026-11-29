pub mod ssh;

use keyring::Entry;

const SERVICE_NAME: &str = "dev.ldbm.app";

pub fn save_secret(connection_id: &str, password: &str) -> Result<(), String> {
    if password.is_empty() {
        return Ok(());
    }
    let entry = Entry::new(SERVICE_NAME, connection_id).map_err(|e| e.to_string())?;
    entry.set_password(password).map_err(|e| e.to_string())
}

pub fn get_secret(connection_id: &str) -> Option<String> {
    let entry = Entry::new(SERVICE_NAME, connection_id).ok()?;
    entry.get_password().ok()
}

pub fn delete_secret(connection_id: &str) -> Result<(), String> {
    let entry = Entry::new(SERVICE_NAME, connection_id).map_err(|e| e.to_string())?;
    match entry.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(e.to_string()),
    }
}
