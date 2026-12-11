// 05d §3.4: the app's own commands are permissioned, so only the capability below (local pages) may call them.
fn main() {
    tauri_build::try_build(
        tauri_build::Attributes::new().app_manifest(tauri_build::AppManifest::new().commands(&[
            "get_hub",
            "probe_hub",
            "set_hub",
            "retry_hub",
        ])),
    )
    .expect("failed to run tauri-build");
}
