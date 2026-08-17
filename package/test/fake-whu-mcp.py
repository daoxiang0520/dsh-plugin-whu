"""Fake MCP stdio server for Node smoke tests. No third-party deps."""
import json
import sys

TOOLS = [
    {
        "name": "login_password",
        "description": "login",
        "inputSchema": {
            "type": "object",
            "properties": {
                "student_id": {"type": "string"},
                "password": {"type": "string"},
            },
            "required": ["student_id", "password"],
        },
    },
    {"name": "get_weather", "description": "weather", "inputSchema": {"type": "object", "properties": {}}},
    {"name": "get_seats", "description": "seats", "inputSchema": {"type": "object", "properties": {"date": {"type": "string"}}, "required": ["date"]}},
]


def send(message):
    sys.stdout.write(json.dumps(message) + "\n")
    sys.stdout.flush()


for line in sys.stdin:
    line = line.strip()
    if not line:
        continue
    message = json.loads(line)
    method = message.get("method")
    if method == "initialize":
        send({
            "jsonrpc": "2.0",
            "id": message["id"],
            "result": {
                "protocolVersion": message["params"]["protocolVersion"],
                "capabilities": {"tools": {}},
                "serverInfo": {"name": "fake-whu", "version": "0.0.0"},
            },
        })
    elif method == "tools/list":
        send({"jsonrpc": "2.0", "id": message["id"], "result": {"tools": TOOLS}})
    elif method == "tools/call":
        args = message["params"].get("arguments", {})
        send({
            "jsonrpc": "2.0",
            "id": message["id"],
            "result": {
                "content": [{"type": "text", "text": "fake:" + json.dumps(args, ensure_ascii=False)}],
                "isError": False,
            },
        })
    elif method is not None and message.get("id") is None:
        pass  # notifications/initialized
    else:
        send({"jsonrpc": "2.0", "id": message.get("id"), "error": {"code": -32601, "message": "unknown method"}})
