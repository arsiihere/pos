//! Hub probe: `GET <origin>/health`, classified as 05b M-16. [05d W-6]

use serde::Serialize;
use serde_json::Value;
use std::time::Duration;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum ProbeResult {
    Ok,
    NoAnswer,
    GuestNetwork,
    NotAHub,
    HostNotAllowed,
    Starting,
}

impl ProbeResult {
    pub fn is_ok(&self) -> bool {
        matches!(self, ProbeResult::Ok)
    }

    pub fn message(&self) -> &'static str {
        match self {
            ProbeResult::Ok => "",
            ProbeResult::NoAnswer => "No hub at this address.",
            ProbeResult::GuestNetwork => "Connect this PC to the staff network, not the guest Wi-Fi.",
            ProbeResult::NotAHub => "Not a POS hub.",
            ProbeResult::HostNotAllowed => "Use the address shown on the hub's setup page (with the port).",
            ProbeResult::Starting => "The hub is starting…",
        }
    }
}

/// Classify one `/health` answer. `status` is the HTTP status, `body` the parsed JSON (None if not JSON).
pub fn classify(status: u16, body: Option<&Value>) -> ProbeResult {
    let Some(body) = body else {
        return ProbeResult::NotAHub;
    };
    if status != 200 {
        let code = body.pointer("/error/code").and_then(Value::as_str);
        return match code {
            Some("HOST_NOT_ALLOWED") => ProbeResult::HostNotAllowed,
            _ => ProbeResult::NotAHub,
        };
    }
    let Some(data) = body.get("data").and_then(Value::as_object) else {
        return ProbeResult::NotAHub;
    };
    // The guest answer carries `status` only (hub lib/health.ts).
    if data.len() == 1 && data.contains_key("status") {
        return ProbeResult::GuestNetwork;
    }
    if !data.contains_key("hub_version") {
        return ProbeResult::NotAHub;
    }
    let ready = data.get("status").and_then(Value::as_str) == Some("ready");
    let provisioned = data.get("provisioned").and_then(Value::as_bool) == Some(true);
    if ready && provisioned {
        ProbeResult::Ok
    } else {
        ProbeResult::Starting
    }
}

/// Blocking probe with a 3 s budget. Call off the UI thread. [W-2]
pub fn probe(origin: &str) -> ProbeResult {
    let agent = ureq::AgentBuilder::new()
        .timeout_connect(Duration::from_millis(1500))
        .timeout(Duration::from_secs(3))
        .redirects(0)
        .build();
    let url = format!("{origin}/health");
    let response = match agent
        .get(&url)
        .set("X-Client-Version", env!("CARGO_PKG_VERSION"))
        .call()
    {
        Ok(r) => r,
        Err(ureq::Error::Status(_, r)) => r,
        Err(ureq::Error::Transport(_)) => return ProbeResult::NoAnswer,
    };
    let status = response.status();
    let body: Option<Value> = response.into_json().ok();
    classify(status, body.as_ref())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    // 05d §10.2 test 9
    #[test]
    fn ready_hub() {
        let b = json!({ "data": { "status": "ready", "provisioned": true, "hub_version": "0.0.0", "boot_step": "x" } });
        assert_eq!(classify(200, Some(&b)), ProbeResult::Ok);
    }

    #[test]
    fn guest_answer() {
        let b = json!({ "data": { "status": "ready" } });
        assert_eq!(classify(200, Some(&b)), ProbeResult::GuestNetwork);
    }

    #[test]
    fn not_a_hub() {
        assert_eq!(classify(200, Some(&json!({ "ok": true }))), ProbeResult::NotAHub);
        assert_eq!(
            classify(200, Some(&json!({ "data": { "status": "ready", "x": 1 } }))),
            ProbeResult::NotAHub
        );
        assert_eq!(classify(200, None), ProbeResult::NotAHub);
        assert_eq!(
            classify(404, Some(&json!({ "error": { "code": "NOT_FOUND" } }))),
            ProbeResult::NotAHub
        );
    }

    #[test]
    fn host_not_allowed() {
        let b = json!({ "error": { "code": "HOST_NOT_ALLOWED", "message": "x", "details": {}, "request_id": "1" } });
        assert_eq!(classify(403, Some(&b)), ProbeResult::HostNotAllowed);
    }

    #[test]
    fn starting_or_in_setup() {
        let booting = json!({ "data": { "status": "booting", "provisioned": true, "hub_version": "0.0.0" } });
        let setup = json!({ "data": { "status": "setup", "provisioned": false, "hub_version": "0.0.0" } });
        assert_eq!(classify(200, Some(&booting)), ProbeResult::Starting);
        assert_eq!(classify(200, Some(&setup)), ProbeResult::Starting);
    }

    #[test]
    fn nothing_listening() {
        // Port 9 (discard) on loopback is closed on CI runners and dev boxes.
        assert_eq!(probe("http://127.0.0.1:9"), ProbeResult::NoAnswer);
    }
}
