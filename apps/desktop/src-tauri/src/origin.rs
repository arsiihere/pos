//! Hub origin, path families and the navigation guard. Pure functions, no I/O. [05d W-2, W-3, W-5]

use url::Url;

/// Why a typed hub address was refused. The first-run page shows `message()`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum OriginError {
    Empty,
    NotHttp,
    MissingPort,
    HasPath,
    HasCredentials,
    Invalid,
}

impl OriginError {
    pub fn message(&self) -> &'static str {
        match self {
            OriginError::Empty => "Type the hub address shown on the hub's setup page.",
            OriginError::NotHttp => "The hub address starts with http:// (or type just the IP and port).",
            OriginError::MissingPort => "Add the port, e.g. 192.168.1.10:3000.",
            OriginError::HasPath => "Type only the address and port, nothing after it.",
            OriginError::HasCredentials => "The hub address has no user name or password.",
            OriginError::Invalid => "That is not a hub address. Example: 192.168.1.10:3000",
        }
    }
}

/// `192.168.1.10:3000` or `http://192.168.1.10:3000/` → `http://192.168.1.10:3000` (origin only). [W-2, W-6]
pub fn parse_origin(input: &str) -> Result<String, OriginError> {
    let trimmed = input.trim();
    if trimmed.is_empty() {
        return Err(OriginError::Empty);
    }
    let with_scheme = if trimmed.contains("://") {
        trimmed.to_string()
    } else {
        format!("http://{trimmed}")
    };
    let url = Url::parse(&with_scheme).map_err(|_| OriginError::Invalid)?;
    if url.scheme() != "http" {
        return Err(OriginError::NotHttp);
    }
    if !url.username().is_empty() || url.password().is_some() {
        return Err(OriginError::HasCredentials);
    }
    let host = url.host_str().ok_or(OriginError::Invalid)?;
    // `Url` drops a port equal to the scheme default (80); the hub never runs on 80, and the address must name its port.
    let port = url.port().ok_or(OriginError::MissingPort)?;
    if url.path() != "/" || url.query().is_some() || url.fragment().is_some() {
        return Err(OriginError::HasPath);
    }
    Ok(format!("http://{host}:{port}"))
}

/// The page families the shell remembers as the start page. [W-3]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PathFamily {
    Staff,
    Kds,
    Board,
}

impl PathFamily {
    pub fn path(self) -> &'static str {
        match self {
            PathFamily::Staff => "/staff/",
            PathFamily::Kds => "/kds/",
            PathFamily::Board => "/board/",
        }
    }

    pub fn from_key(key: &str) -> Option<Self> {
        match key {
            "staff" => Some(PathFamily::Staff),
            "kds" => Some(PathFamily::Kds),
            "board" => Some(PathFamily::Board),
            _ => None,
        }
    }

    pub fn key(self) -> &'static str {
        match self {
            PathFamily::Staff => "staff",
            PathFamily::Kds => "kds",
            PathFamily::Board => "board",
        }
    }
}

/// `/staff/…` → Staff, `/kds/…` → Kds, `/board/…` → Board; `/pair`, `/admin/…` and anything else → None. [W-3]
pub fn path_family(path: &str) -> Option<PathFamily> {
    [PathFamily::Staff, PathFamily::Kds, PathFamily::Board]
        .into_iter()
        .find(|f| path == f.path().trim_end_matches('/') || path.starts_with(f.path()))
}

/// What the PC is for, asked on the first-run page. Only a default for the approver's form. [W-3, 05a hardware_hint]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Role {
    Counter,
    Kitchen,
    Board,
}

impl Role {
    pub fn from_key(key: &str) -> Option<Self> {
        match key {
            "counter" => Some(Role::Counter),
            "kitchen" => Some(Role::Kitchen),
            "board" => Some(Role::Board),
            _ => None,
        }
    }

    pub fn key(self) -> &'static str {
        match self {
            Role::Counter => "counter",
            Role::Kitchen => "kitchen",
            Role::Board => "board",
        }
    }

    /// 05a `hardware_hint`: a board pairs as a `cashier_kiosk` with the `board` profile (Foundation M-2).
    pub fn hardware_hint(self) -> &'static str {
        match self {
            Role::Counter | Role::Board => "cashier_kiosk",
            Role::Kitchen => "kds",
        }
    }
}

/// The hub page to open: the remembered family, else the pair page with the role's hint. [W-3]
pub fn start_url(origin: &str, family: Option<PathFamily>, role: Option<Role>) -> String {
    match (family, role) {
        (Some(f), _) => format!("{origin}{}", f.path()),
        (None, Some(r)) => format!("{origin}/pair?hint={}", r.hardware_hint()),
        (None, None) => format!("{origin}/pair"),
    }
}

/// The shell's own pages: `http://tauri.localhost` on Windows, `tauri://localhost` elsewhere (dev only).
pub fn is_local(url: &Url) -> bool {
    match url.scheme() {
        "tauri" => url.host_str() == Some("localhost"),
        "http" | "https" => url.host_str() == Some("tauri.localhost"),
        _ => false,
    }
}

/// Navigation guard: the stored hub origin (scheme, host and port exact) and the shell's own pages only. [W-5]
pub fn navigation_allowed(url: &Url, hub_origin: Option<&str>) -> bool {
    if is_local(url) {
        return true;
    }
    match hub_origin {
        Some(origin) => same_origin(url, origin),
        None => false,
    }
}

pub fn same_origin(url: &Url, origin: &str) -> bool {
    match Url::parse(origin) {
        Ok(o) => {
            url.scheme() == o.scheme()
                && url.host_str() == o.host_str()
                && url.port_or_known_default() == o.port_or_known_default()
        }
        Err(_) => false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    // 05d §10.2 test 8
    #[test]
    fn parses_ip_and_port() {
        assert_eq!(parse_origin("192.168.1.10:3000").unwrap(), "http://192.168.1.10:3000");
        assert_eq!(
            parse_origin("  http://192.168.1.10:3000/ ").unwrap(),
            "http://192.168.1.10:3000"
        );
        assert_eq!(parse_origin("hub.local:8080").unwrap(), "http://hub.local:8080");
    }

    #[test]
    fn refuses_bad_addresses() {
        assert_eq!(parse_origin(""), Err(OriginError::Empty));
        assert_eq!(parse_origin("192.168.1.10"), Err(OriginError::MissingPort));
        assert_eq!(parse_origin("http://192.168.1.10:80"), Err(OriginError::MissingPort));
        assert_eq!(parse_origin("https://192.168.1.10:3000"), Err(OriginError::NotHttp));
        assert_eq!(parse_origin("192.168.1.10:3000/staff/"), Err(OriginError::HasPath));
        assert_eq!(parse_origin("192.168.1.10:3000/?a=1"), Err(OriginError::HasPath));
        assert_eq!(
            parse_origin("http://u:p@192.168.1.10:3000"),
            Err(OriginError::HasCredentials)
        );
        assert_eq!(parse_origin("ftp://192.168.1.10:3000"), Err(OriginError::NotHttp));
        assert_eq!(parse_origin("http://:3000"), Err(OriginError::Invalid));
    }

    // 05d §10.2 test 10
    #[test]
    fn remembers_only_page_families() {
        assert_eq!(path_family("/staff/"), Some(PathFamily::Staff));
        assert_eq!(path_family("/staff"), Some(PathFamily::Staff));
        assert_eq!(path_family("/staff/index.html"), Some(PathFamily::Staff));
        assert_eq!(path_family("/kds/"), Some(PathFamily::Kds));
        assert_eq!(path_family("/board/"), Some(PathFamily::Board));
        assert_eq!(path_family("/pair"), None);
        assert_eq!(path_family("/admin/devices"), None);
        assert_eq!(path_family("/staffroom/"), None);
        assert_eq!(path_family("/"), None);
    }

    #[test]
    fn start_url_prefers_the_remembered_family() {
        let o = "http://10.0.0.2:3000";
        assert_eq!(
            start_url(o, Some(PathFamily::Kds), Some(Role::Counter)),
            "http://10.0.0.2:3000/kds/"
        );
        assert_eq!(
            start_url(o, None, Some(Role::Kitchen)),
            "http://10.0.0.2:3000/pair?hint=kds"
        );
        assert_eq!(
            start_url(o, None, Some(Role::Board)),
            "http://10.0.0.2:3000/pair?hint=cashier_kiosk"
        );
        assert_eq!(start_url(o, None, None), "http://10.0.0.2:3000/pair");
    }

    // 05d §10.2 test 11
    #[test]
    fn guard_allows_hub_and_local_only() {
        let hub = Some("http://10.0.0.2:3000");
        let ok = |s: &str| navigation_allowed(&Url::parse(s).unwrap(), hub);
        assert!(ok("http://10.0.0.2:3000/staff/"));
        assert!(ok("http://10.0.0.2:3000/pair?hint=kds"));
        assert!(ok("http://tauri.localhost/setup.html"));
        assert!(ok("tauri://localhost/index.html"));
        assert!(!ok("http://10.0.0.2:3001/staff/"));
        assert!(!ok("https://10.0.0.2:3000/staff/"));
        assert!(!ok("http://10.0.0.3:3000/staff/"));
        assert!(!ok("https://google.com/"));
        assert!(!ok("file:///C:/Windows/"));
        assert!(!navigation_allowed(&Url::parse("http://10.0.0.2:3000/").unwrap(), None));
    }
}
