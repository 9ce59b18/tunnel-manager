"""
SSH Tunnel Manager Backend
"""

from fastapi import FastAPI, HTTPException, Depends, status
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from typing import Optional, List
import uuid
import subprocess
import os
import secrets
from datetime import datetime, timedelta
from datetime import UTC
import jwt
from pathlib import Path
import docker
import json
import logging
import bcrypt as bcrypt_lib

# Logging
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

# Configuration
SECRET_KEY = os.getenv("SECRET_KEY", secrets.token_urlsafe(32))
ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_MINUTES = int(os.getenv("ACCESS_TOKEN_EXPIRE_MINUTES", "1440"))

# Initialize Docker client lazily to avoid startup errors
DOCKER_CLIENT = None

def get_docker_client():
    global DOCKER_CLIENT
    if DOCKER_CLIENT is None:
        try:
            DOCKER_CLIENT = docker.from_env()
            logger.info("Docker client initialized successfully")
        except Exception as e:
            logger.error(f"Failed to initialize Docker client: {e}")
            raise HTTPException(
                status_code=500, 
                detail="Cannot connect to Docker. Ensure /var/run/docker.sock is mounted and accessible."
            )
    return DOCKER_CLIENT

BASE_DIR = Path(os.getenv("TUNNEL_DATA_DIR", "/var/lib/tunnel-manager"))
USERS_FILE = BASE_DIR / "users.json"
TUNNELS_FILE = BASE_DIR / "tunnels.json"

BASE_DIR.mkdir(exist_ok=True, parents=True)

app = FastAPI(
    title="SSH Tunnel Manager API",
    description="A RESTful API for managing SSH reverse tunnels with Docker containers",
    version="1.0.0",
    docs_url="/api/docs",
    openapi_url="/api/openapi.json",
    openapi_tags=[
        {"name": "Authentication", "description": "User authentication and authorization"},
        {"name": "Users", "description": "User management (admin only)"},
        {"name": "Tunnels", "description": "SSH tunnel management"},
        {"name": "Health", "description": "Service health checks"}
    ]
)
security = HTTPBearer()

# Password hashing - use bcrypt directly for better compatibility
import bcrypt as bcrypt_lib

def hash_password(password: str) -> str:
    """Hash password using bcrypt"""
    return bcrypt_lib.hashpw(password.encode('utf-8'), bcrypt_lib.gensalt()).decode('utf-8')

def verify_password(plain_password: str, hashed_password: str) -> bool:
    """Verify password against hash"""
    return bcrypt_lib.checkpw(plain_password.encode('utf-8'), hashed_password.encode('utf-8'))

# CORS
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Models
class LoginRequest(BaseModel):
    username: str = Field(..., description="Username for authentication")
    password: str = Field(..., description="User password")
    
    class Config:
        json_schema_extra = {
            "example": {
                "username": "admin",
                "password": "admin123"
            }
        }

class Token(BaseModel):
    access_token: str = Field(..., description="JWT access token")
    token_type: str = Field(..., description="Token type (always 'bearer')")

class UserCreate(BaseModel):
    username: str = Field(..., description="Unique username")
    password: str = Field(..., description="User password")
    is_admin: bool = Field(False, description="Admin privileges flag")
    
    class Config:
        json_schema_extra = {
            "example": {
                "username": "newuser",
                "password": "securepassword",
                "is_admin": False
            }
        }

class User(BaseModel):
    username: str = Field(..., description="Username")
    is_active: bool = Field(True, description="Account active status")
    is_admin: bool = Field(False, description="Admin privileges")

class TunnelCreate(BaseModel):
    name: str = Field(..., description="Tunnel name")
    exposed_port: int = Field(..., ge=1, le=65535, description="Port to expose publicly (1-65535)")
    description: Optional[str] = Field(None, description="Optional tunnel description")
    
    class Config:
        json_schema_extra = {
            "example": {
                "name": "My Web Server",
                "exposed_port": 8080,
                "description": "Development web server tunnel"
            }
        }

class Tunnel(BaseModel):
    id: str = Field(..., description="Unique tunnel identifier")
    name: str = Field(..., description="Tunnel name")
    description: Optional[str] = Field(None, description="Tunnel description")
    ssh_port: int = Field(..., description="SSH port for this tunnel")
    exposed_port: int = Field(..., description="Exposed public port")
    username: str = Field(..., description="SSH username")
    public_key: str = Field(..., description="SSH public key")
    private_key: str = Field(..., description="SSH private key")
    status: str = Field(..., description="Tunnel status (running/stopped)")
    created_at: str = Field(..., description="Creation timestamp (ISO 8601)")
    container_id: Optional[str] = Field(None, description="Docker container ID")
    owner: str = Field(..., description="Username of tunnel owner")

class TunnelStatus(BaseModel):
    id: str = Field(..., description="Tunnel identifier")
    status: str = Field(..., description="Tunnel status")
    container_status: Optional[str] = Field(None, description="Container status")

class ConnectionInfo(BaseModel):
    ssh_command: str = Field(..., description="SSH command to establish tunnel")
    autossh_command: str = Field(..., description="AutoSSH command for persistent tunnel")
    server_ip: str = Field(..., description="Server IP address")
    ssh_port: int = Field(..., description="SSH port")
    exposed_port: int = Field(..., description="Exposed port")
    username: str = Field(..., description="SSH username")

class DeleteResponse(BaseModel):
    status: str = Field(..., description="Deletion status")

class HealthResponse(BaseModel):
    status: str = Field(..., description="Service health status")
    docker: bool = Field(..., description="Docker connectivity status")

# User Management
def load_users():
    if USERS_FILE.exists():
        with open(USERS_FILE, 'r') as f:
            return json.load(f)
    # Default admin user
    default_users = {
        "admin": {
            "username": "admin",
            "password_hash": hash_password("admin123"),
            "is_active": True,
            "is_admin": True
        }
    }
    save_users(default_users)
    return default_users

def save_users(users):
    with open(USERS_FILE, 'w') as f:
        json.dump(users, f, indent=2)

USERS = load_users()

# Tunnel Storage
def load_tunnels():
    if TUNNELS_FILE.exists():
        with open(TUNNELS_FILE, 'r') as f:
            data = json.load(f)
            return {k: Tunnel(**v) for k, v in data.items()}
    return {}

def save_tunnels():
    data = {k: v.dict() for k, v in TUNNELS.items()}
    with open(TUNNELS_FILE, 'w') as f:
        json.dump(data, f, indent=2)

TUNNELS = load_tunnels()

# Helper Functions
def create_access_token(data: dict):
    to_encode = data.copy()
    expire = datetime.now(UTC) + timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES)
    to_encode.update({"exp": expire})
    return jwt.encode(to_encode, SECRET_KEY, algorithm=ALGORITHM)

def verify_token(credentials: HTTPAuthorizationCredentials = Depends(security)):
    try:
        token = credentials.credentials
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
        username: str = payload.get("sub")
        if username is None or username not in USERS:
            raise HTTPException(status_code=401, detail="Invalid authentication")
        return username
    except jwt.PyJWTError:
        raise HTTPException(status_code=401, detail="Invalid authentication")

def verify_admin(username: str = Depends(verify_token)):
    if not USERS[username].get("is_admin", False):
        raise HTTPException(status_code=403, detail="Admin privileges required")
    return username

def generate_ssh_port():
    base = secrets.randbelow(550)
    return 10222 + base * 100

def generate_ed25519_keypair():
    temp_dir = BASE_DIR / "temp_keys"
    temp_dir.mkdir(exist_ok=True, mode=0o700)
    
    key_name = f"key_{uuid.uuid4().hex}"
    key_path = temp_dir / key_name
    
    subprocess.run([
        "ssh-keygen", "-t", "ed25519", "-f", str(key_path),
        "-N", "", "-C", "tunnel-key"
    ], check=True, capture_output=True, text=True)
    
    with open(key_path, "r") as f:
        private_key = f.read()
    with open(f"{key_path}.pub", "r") as f:
        public_key = f.read().strip()
    
    os.remove(key_path)
    os.remove(f"{key_path}.pub")
    
    if not private_key.endswith('\n'):
        private_key += '\n'
    
    return public_key, private_key

def create_tunnel_files(tunnel: Tunnel):
    tunnel_dir = BASE_DIR / tunnel.id
    tunnel_dir.mkdir(exist_ok=True)
    
    sshd_config = f"""Port 2222
ListenAddress 0.0.0.0
HostKey /etc/ssh/ssh_host_ed25519_key
PubkeyAuthentication yes
PasswordAuthentication no
PermitRootLogin no
ChallengeResponseAuthentication no
PermitEmptyPasswords no
StrictModes yes
MaxAuthTries 3
MaxSessions 10
AllowTcpForwarding yes
GatewayPorts yes
PermitTunnel yes
AllowAgentForwarding yes
X11Forwarding no
ClientAliveInterval 30
ClientAliveCountMax 3
TCPKeepAlive yes
SyslogFacility AUTH
LogLevel INFO
AllowUsers {tunnel.username}
PubkeyAcceptedKeyTypes ssh-ed25519
HostKeyAlgorithms ssh-ed25519
Subsystem sftp /usr/lib/openssh/sftp-server
"""
    
    dockerfile = f"""FROM alpine:latest
RUN apk add --no-cache openssh-server openssh
RUN adduser -D -s /bin/sh {tunnel.username} && passwd -u {tunnel.username}
RUN mkdir -p /var/run/sshd /home/{tunnel.username}/.ssh && \\
    chown -R {tunnel.username}:{tunnel.username} /home/{tunnel.username} && \\
    chmod 700 /home/{tunnel.username}/.ssh
COPY sshd_config /etc/ssh/sshd_config
COPY authorized_keys /home/{tunnel.username}/.ssh/authorized_keys
RUN chown {tunnel.username}:{tunnel.username} /home/{tunnel.username}/.ssh/authorized_keys && \\
    chmod 600 /home/{tunnel.username}/.ssh/authorized_keys
RUN ssh-keygen -t ed25519 -f /etc/ssh/ssh_host_ed25519_key -N ""
EXPOSE 2222 {tunnel.exposed_port}
CMD ["/usr/sbin/sshd", "-D", "-e"]
"""
    
    (tunnel_dir / "sshd_config").write_text(sshd_config)
    (tunnel_dir / "Dockerfile").write_text(dockerfile)
    (tunnel_dir / "authorized_keys").write_text(tunnel.public_key + '\n')
    (tunnel_dir / "private_key").write_text(tunnel.private_key)
    (tunnel_dir / "private_key").chmod(0o600)
    (tunnel_dir / "authorized_keys").chmod(0o644)
    
    return tunnel_dir

def deploy_tunnel_container(tunnel: Tunnel):
    tunnel_dir = create_tunnel_files(tunnel)
    client = get_docker_client()
    
    image, _ = client.images.build(
        path=str(tunnel_dir),
        tag=f"ssh-tunnel-{tunnel.id}",
        rm=True
    )
    
    port_bindings = {
        '2222/tcp': int(tunnel.ssh_port),
        f'{tunnel.exposed_port}/tcp': int(tunnel.exposed_port)
    }
    
    container = client.containers.run(
        image.id,
        name=f"ssh-tunnel-{tunnel.id}",
        hostname=f"tunnel-{tunnel.name.lower().replace(' ', '-')}",
        ports=port_bindings,
        detach=True,
        restart_policy={"Name": "unless-stopped"},
        network_mode="bridge"
    )
    
    return container.id

def stop_tunnel_container(tunnel_id: str):
    try:
        client = get_docker_client()
        container = client.containers.get(f"ssh-tunnel-{tunnel_id}")
        container.stop()
        container.remove()
    except docker.errors.NotFound:
        pass

# API Endpoints - Auth
@app.post(
    "/api/auth/login",
    response_model=Token,
    tags=["Authentication"],
    summary="Login to get access token",
    description="Authenticate with username and password to receive a JWT access token"
)
async def login(request: LoginRequest):
    user = USERS.get(request.username)
    if not user or not verify_password(request.password, user["password_hash"]):
        raise HTTPException(status_code=401, detail="Invalid credentials")
    
    if not user["is_active"]:
        raise HTTPException(status_code=403, detail="User is inactive")
    
    access_token = create_access_token(data={"sub": request.username})
    return {"access_token": access_token, "token_type": "bearer"}

@app.get(
    "/api/auth/me",
    response_model=User,
    tags=["Authentication"],
    summary="Get current user",
    description="Retrieve information about the currently authenticated user"
)
async def get_current_user(username: str = Depends(verify_token)):
    user = USERS[username]
    return User(
        username=user["username"],
        is_active=user["is_active"],
        is_admin=user.get("is_admin", False)
    )

# User Management (Admin only)
@app.post(
    "/api/users",
    response_model=User,
    tags=["Users"],
    summary="Create new user",
    description="Create a new user account (admin only)",
    status_code=status.HTTP_201_CREATED
)
async def create_user(user_create: UserCreate, admin: str = Depends(verify_admin)):
    if user_create.username in USERS:
        raise HTTPException(status_code=400, detail="User already exists")
    
    USERS[user_create.username] = {
        "username": user_create.username,
        "password_hash": hash_password(user_create.password),
        "is_active": True,
        "is_admin": user_create.is_admin
    }
    save_users(USERS)
    
    return User(
        username=user_create.username,
        is_active=True,
        is_admin=user_create.is_admin
    )

@app.get(
    "/api/users",
    response_model=List[User],
    tags=["Users"],
    summary="List all users",
    description="Get a list of all users in the system (admin only)"
)
async def list_users(admin: str = Depends(verify_admin)):
    return [
        User(
            username=u["username"],
            is_active=u["is_active"],
            is_admin=u.get("is_admin", False)
        )
        for u in USERS.values()
    ]

@app.delete(
    "/api/users/{username}",
    response_model=DeleteResponse,
    tags=["Users"],
    summary="Delete user",
    description="Delete a user account (admin only, cannot delete self)"
)
async def delete_user(username: str, admin: str = Depends(verify_admin)):
    if username == admin:
        raise HTTPException(status_code=400, detail="Cannot delete yourself")
    if username not in USERS:
        raise HTTPException(status_code=404, detail="User not found")
    
    del USERS[username]
    save_users(USERS)
    return {"status": "deleted"}

# Tunnel Endpoints
@app.post(
    "/api/tunnels",
    response_model=Tunnel,
    tags=["Tunnels"],
    summary="Create new tunnel",
    description="Create a new SSH reverse tunnel configuration",
    status_code=status.HTTP_201_CREATED
)
async def create_tunnel(tunnel_create: TunnelCreate, username: str = Depends(verify_token)):
    tunnel_id = str(uuid.uuid4())
    public_key, private_key = generate_ed25519_keypair()
    
    tunnel = Tunnel(
        id=tunnel_id,
        name=tunnel_create.name,
        description=tunnel_create.description,
        ssh_port=generate_ssh_port(),
        exposed_port=tunnel_create.exposed_port,
        username="tunnel",
        public_key=public_key,
        private_key=private_key,
        status="stopped",
        created_at=datetime.now(UTC).isoformat(),
        container_id=None,
        owner=username
    )
    
    TUNNELS[tunnel_id] = tunnel
    save_tunnels()
    return tunnel

@app.get(
    "/api/tunnels",
    response_model=List[Tunnel],
    tags=["Tunnels"],
    summary="List tunnels",
    description="Get all tunnels (users see only their own, admins see all)"
)
async def list_tunnels(username: str = Depends(verify_token)):
    if USERS[username].get("is_admin", False):
        return list(TUNNELS.values())
    return [t for t in TUNNELS.values() if t.owner == username]

@app.get(
    "/api/tunnels/{tunnel_id}",
    response_model=Tunnel,
    tags=["Tunnels"],
    summary="Get tunnel details",
    description="Retrieve detailed information about a specific tunnel"
)
async def get_tunnel(tunnel_id: str, username: str = Depends(verify_token)):
    if tunnel_id not in TUNNELS:
        raise HTTPException(status_code=404, detail="Tunnel not found")
    
    tunnel = TUNNELS[tunnel_id]
    if tunnel.owner != username and not USERS[username].get("is_admin", False):
        raise HTTPException(status_code=403, detail="Access denied")
    
    return tunnel

@app.post(
    "/api/tunnels/{tunnel_id}/start",
    response_model=TunnelStatus,
    tags=["Tunnels"],
    summary="Start tunnel",
    description="Start a stopped tunnel by deploying its Docker container"
)
async def start_tunnel(tunnel_id: str, username: str = Depends(verify_token)):
    if tunnel_id not in TUNNELS:
        raise HTTPException(status_code=404, detail="Tunnel not found")
    
    tunnel = TUNNELS[tunnel_id]
    if tunnel.owner != username and not USERS[username].get("is_admin", False):
        raise HTTPException(status_code=403, detail="Access denied")
    
    try:
        container_id = deploy_tunnel_container(tunnel)
        tunnel.container_id = container_id
        tunnel.status = "running"
        save_tunnels()
        
        return TunnelStatus(id=tunnel_id, status="running", container_status="running")
    except Exception as e:
        logger.error(f"Failed to start tunnel {tunnel_id}: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to start tunnel: {str(e)}")

@app.post(
    "/api/tunnels/{tunnel_id}/stop",
    response_model=TunnelStatus,
    tags=["Tunnels"],
    summary="Stop tunnel",
    description="Stop a running tunnel by removing its Docker container"
)
async def stop_tunnel(tunnel_id: str, username: str = Depends(verify_token)):
    if tunnel_id not in TUNNELS:
        raise HTTPException(status_code=404, detail="Tunnel not found")
    
    tunnel = TUNNELS[tunnel_id]
    if tunnel.owner != username and not USERS[username].get("is_admin", False):
        raise HTTPException(status_code=403, detail="Access denied")
    
    try:
        stop_tunnel_container(tunnel_id)
        tunnel.status = "stopped"
        tunnel.container_id = None
        save_tunnels()
        
        return TunnelStatus(id=tunnel_id, status="stopped", container_status=None)
    except Exception as e:
        logger.error(f"Failed to stop tunnel {tunnel_id}: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to stop tunnel: {str(e)}")

@app.delete(
    "/api/tunnels/{tunnel_id}",
    response_model=DeleteResponse,
    tags=["Tunnels"],
    summary="Delete tunnel",
    description="Permanently delete a tunnel and its associated resources"
)
async def delete_tunnel(tunnel_id: str, username: str = Depends(verify_token)):
    if tunnel_id not in TUNNELS:
        raise HTTPException(status_code=404, detail="Tunnel not found")
    
    tunnel = TUNNELS[tunnel_id]
    if tunnel.owner != username and not USERS[username].get("is_admin", False):
        raise HTTPException(status_code=403, detail="Access denied")
    
    if tunnel.status == "running":
        stop_tunnel_container(tunnel_id)
    
    tunnel_dir = BASE_DIR / tunnel_id
    if tunnel_dir.exists():
        import shutil
        shutil.rmtree(tunnel_dir)
    
    del TUNNELS[tunnel_id]
    save_tunnels()
    
    return {"status": "deleted"}

@app.get(
    "/api/tunnels/{tunnel_id}/connection-info",
    response_model=ConnectionInfo,
    tags=["Tunnels"],
    summary="Get connection info",
    description="Retrieve SSH connection commands and details for establishing the tunnel"
)
async def get_connection_info(tunnel_id: str, username: str = Depends(verify_token)):
    if tunnel_id not in TUNNELS:
        raise HTTPException(status_code=404, detail="Tunnel not found")
    
    tunnel = TUNNELS[tunnel_id]
    if tunnel.owner != username and not USERS[username].get("is_admin", False):
        raise HTTPException(status_code=403, detail="Access denied")
    
    server_ip = os.getenv("SERVER_IP", "your-server-ip")
    
    return {
        "ssh_command": f"ssh -M 0 -N -R {tunnel.exposed_port}:localhost:YOUR_LOCAL_PORT -i ./tunnel-{tunnel_id}-key -l {tunnel.username} -J {server_ip}:{tunnel.ssh_port}",
        "autossh_command": f"autossh -M 0 -o \"ServerAliveInterval 30\" -o \"ServerAliveCountMax 3\" -N -R {tunnel.exposed_port}:localhost:YOUR_LOCAL_PORT -i ./tunnel-{tunnel_id}-key -l {tunnel.username} -J {server_ip}:{tunnel.ssh_port}",
        "server_ip": server_ip,
        "ssh_port": tunnel.ssh_port,
        "exposed_port": tunnel.exposed_port,
        "username": tunnel.username
    }

@app.get(
    "/health",
    response_model=HealthResponse,
    tags=["Health"],
    summary="Health check",
    description="Check the health status of the service and Docker connectivity"
)
async def health():
    try:
        client = get_docker_client()
        docker_status = client.ping()
    except Exception as e:
        docker_status = False
        logger.error(f"Docker health check failed: {e}")
    
    return {
        "status": "healthy" if docker_status else "degraded",
        "docker": docker_status
    }

# Serve Frontend
app.mount("/assets", StaticFiles(directory="frontend/dist/assets"), name="assets")

@app.get("/{full_path:path}")
async def serve_frontend(full_path: str):
    if full_path.startswith("api/"):
        raise HTTPException(status_code=404)
    
    file_path = Path("frontend/dist") / full_path
    if file_path.is_file():
        return FileResponse(file_path)
    
    return FileResponse("frontend/dist/index.html")

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8000)