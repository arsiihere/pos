//! The shell's local settings file (not a secret). [05d §5]
//! Batch 1 holds the hub origin, the PC's role and the remembered page family; later batches add the display,
//! drawer, scale and service-PIN fields named in §5.

use crate::origin::{PathFamily, Role};
use serde::{Deserialize, Serialize};
use std::fs;
use std::io;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Settings {
    #[serde(default)]
    pub hub_origin: Option<String>,
    #[serde(default)]
    pub role: Option<String>,
    #[serde(default)]
    pub last_path_family: Option<String>,
}

impl Settings {
    pub fn role(&self) -> Option<Role> {
        self.role.as_deref().and_then(Role::from_key)
    }

    pub fn family(&self) -> Option<PathFamily> {
        self.last_path_family.as_deref().and_then(PathFamily::from_key)
    }

    /// A new hub forgets the remembered page: the PC pairs again there. [W-20]
    pub fn set_hub(&mut self, origin: String, role: Role) {
        if self.hub_origin.as_deref() != Some(origin.as_str()) {
            self.last_path_family = None;
        }
        self.hub_origin = Some(origin);
        self.role = Some(role.key().to_string());
    }

    /// Returns true when the stored family changed (the caller then saves).
    pub fn remember_family(&mut self, family: PathFamily) -> bool {
        let key = Some(family.key().to_string());
        if self.last_path_family == key {
            return false;
        }
        self.last_path_family = key;
        true
    }
}

pub fn file_in(dir: &Path) -> PathBuf {
    dir.join("settings.json")
}

/// A missing or unreadable file is "first run", never a crash.
pub fn load(path: &Path) -> Settings {
    fs::read_to_string(path)
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

/// Write to a temp file then rename, so a power cut never leaves half a file.
pub fn save(path: &Path, settings: &Settings) -> io::Result<()> {
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir)?;
    }
    let tmp = path.with_extension("json.tmp");
    fs::write(&tmp, serde_json::to_vec_pretty(settings).map_err(io::Error::other)?)?;
    fs::rename(&tmp, path)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("pos-desktop-test-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        d
    }

    #[test]
    fn missing_or_broken_file_is_first_run() {
        let d = temp_dir("missing");
        assert_eq!(load(&file_in(&d)), Settings::default());
        fs::create_dir_all(&d).unwrap();
        fs::write(file_in(&d), "{ not json").unwrap();
        assert_eq!(load(&file_in(&d)), Settings::default());
    }

    #[test]
    fn round_trip() {
        let d = temp_dir("roundtrip");
        let mut s = Settings::default();
        s.set_hub("http://10.0.0.2:3000".into(), Role::Kitchen);
        assert!(s.remember_family(PathFamily::Kds));
        assert!(!s.remember_family(PathFamily::Kds));
        save(&file_in(&d), &s).unwrap();
        let back = load(&file_in(&d));
        assert_eq!(back, s);
        assert_eq!(back.role(), Some(Role::Kitchen));
        assert_eq!(back.family(), Some(PathFamily::Kds));
    }

    #[test]
    fn a_new_hub_forgets_the_page() {
        let mut s = Settings::default();
        s.set_hub("http://10.0.0.2:3000".into(), Role::Counter);
        s.remember_family(PathFamily::Staff);
        s.set_hub("http://10.0.0.2:3000".into(), Role::Counter);
        assert_eq!(s.family(), Some(PathFamily::Staff));
        s.set_hub("http://10.0.0.9:3000".into(), Role::Counter);
        assert_eq!(s.family(), None);
    }
}
