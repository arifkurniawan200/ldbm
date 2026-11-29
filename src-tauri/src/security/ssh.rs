use std::net::{TcpListener, TcpStream};
use std::process::{Child, Command, Stdio};
use std::time::{Duration, Instant};

pub struct SshTunnelHandle {
    child: Child,
    pub local_port: u16,
}

impl SshTunnelHandle {
    pub fn start(
        ssh_host: &str,
        ssh_port: u16,
        ssh_user: &str,
        ssh_key_path: Option<&str>,
        remote_host: &str,
        remote_port: u16,
    ) -> Result<Self, String> {
        let listener = TcpListener::bind("127.0.0.1:0").map_err(|e| e.to_string())?;
        let local_port = listener.local_addr().map_err(|e| e.to_string())?.port();
        drop(listener);

        let forward_spec = format!("127.0.0.1:{}:{}:{}", local_port, remote_host, remote_port);
        let mut cmd = Command::new("ssh");
        cmd.arg("-N")
            .arg("-o")
            .arg("ExitOnForwardFailure=yes")
            .arg("-o")
            .arg("StrictHostKeyChecking=accept-new")
            .arg("-o")
            .arg("BatchMode=yes")
            .arg("-p")
            .arg(ssh_port.to_string())
            .arg("-L")
            .arg(&forward_spec);

        if let Some(key) = ssh_key_path {
            if !key.trim().is_empty() {
                cmd.arg("-i").arg(key.trim());
            }
        }

        cmd.arg(format!("{}@{}", ssh_user, ssh_host))
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::piped());

        #[cfg(target_os = "windows")]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x08000000); // CREATE_NO_WINDOW
        }

        let mut child = cmd
            .spawn()
            .map_err(|e| format!("Failed to start ssh tunnel: {}", e))?;

        let deadline = Instant::now() + Duration::from_secs(6);
        while Instant::now() < deadline {
            if let Ok(Some(status)) = child.try_wait() {
                return Err(format!("SSH tunnel exited early ({})", status));
            }
            if TcpStream::connect(("127.0.0.1", local_port)).is_ok() {
                return Ok(Self { child, local_port });
            }
            std::thread::sleep(Duration::from_millis(120));
        }

        let _ = child.kill();
        Err("SSH tunnel timed out waiting for local port forward".into())
    }
}

impl Drop for SshTunnelHandle {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}
