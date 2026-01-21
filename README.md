# json-validate

MCP server for validating JSON against JSON Schema with project-specific configuration.

## Features

- **validate**: Validate a JSON file against its schema
- **validate_batch**: Batch validate all JSON files in a directory
- **fix**: Validate and return errors with current content for fixing
- **describe**: View schema definition details, including field descriptions, types, and enums
- **list_schemas**: List all supported schema types and their directories

## Installation

```bash
npm install
npm run build
```

## Usage

### STDIO Transport (Default)

```bash
node dist/index.js
```

### HTTP Transport

```bash
node dist/index.js --transport http --port 3000
```

## Configuration

The server reads configuration from environment variables:

| Variable | Description | Default |
|----------|-------------|---------|
| `PROJECT_ROOT` | Project root directory | Current working directory |
| `SCHEMA_FILE` | Main schema file path | `configs/schema/schema.json` |
| `VSCODE_SCHEMA_FILE` | VSCode schema mappings file | `configs/schema/vscode-json-schemas.json` |
| `DATAS_DIR` | Data directory | `configs/datas` |

### MCP Configuration

Add to your project's `.mcp.json`:

```json
{
  "mcpServers": {
    "json-validate": {
      "command": "node",
      "args": ["/path/to/json-validate/dist/index.js"],
      "env": {
        "SCHEMA_FILE": "configs/schema/schema.json",
        "VSCODE_SCHEMA_FILE": "configs/schema/vscode-json-schemas.json"
      }
    }
  }
}
```

### VSCode Schema Mappings

The server automatically parses mappings from `vscode-json-schemas.json`:

```json
{
  "json.schemas": [
    {
      "fileMatch": ["datas/buff/**/*.json"],
      "url": "./configs/schema/definitions/i-buff-data.schema.json"
    }
  ]
}
```

## Tools

### validate

Validate a single JSON file.

**Input:**
```json
{
  "path": "buff/burning.json"
}
```

**Output:**
```json
{
  "ok": true,
  "path": "/project/configs/datas/buff/burning.json",
  "schema": "IBuffDataDataFile",
  "valid": true,
  "errors": []
}
```

### validate_batch

Batch validate all JSON files in a directory.

**Input:**
```json
{
  "directory": "buff"
}
```

**Output:**
```json
{
  "ok": true,
  "directory": "/project/configs/datas/buff",
  "summary": { "total": 10, "passed": 8, "failed": 2 },
  "results": [
    { "file": "invalid.json", "valid": false, "errors": [...] }
  ]
}
```

### fix

Validate and return errors with current content for fixing.

**Input:**
```json
{
  "path": "buff/burning.json"
}
```

**Output:**
```json
{
  "ok": true,
  "path": "/project/configs/datas/buff/burning.json",
  "schema": "IBuffDataDataFile",
  "valid": false,
  "errors": [...],
  "currentContent": { ... },
  "suggestion": "Review errors and fix the JSON content accordingly"
}
```

### describe

View schema definition details.

**Input (view all properties):**
```json
{
  "definition": "buff"
}
```

**Output:**
```json
{
  "ok": true,
  "definition": "IBuffDataDataFile",
  "description": "Buff data configuration",
  "properties": {
    "id": { "type": "string", "description": "Unique identifier", "required": true },
    "duration": { "type": "number", "description": "Duration in seconds", "required": false }
  },
  "required": ["id"]
}
```

**Input (view specific property):**
```json
{
  "definition": "buff",
  "property": "duration"
}
```

**Output:**
```json
{
  "ok": true,
  "definition": "IBuffDataDataFile",
  "property": "duration",
  "schema": {
    "type": "number",
    "description": "Buff duration in seconds, 0 or negative means permanent"
  }
}
```

### list_schemas

List all supported schema types.

**Input:**
```json
{}
```

**Output:**
```json
{
  "ok": true,
  "projectRoot": "/project",
  "schemaFile": "configs/schema/schema.json",
  "datasDir": "configs/datas",
  "mappings": [
    { "pattern": "buff/", "definition": "IBuffDataDataFile" },
    { "pattern": "skill/", "definition": "SkillDataConfigDataFile" }
  ]
}
```

## Path Formats

The server supports multiple path formats:

- Relative: `buff/burning.json` → `{PROJECT_ROOT}/configs/datas/buff/burning.json`
- Full relative: `configs/datas/buff/burning.json` → `{PROJECT_ROOT}/configs/datas/buff/burning.json`
- Absolute: `/path/to/file.json` → `/path/to/file.json`

## License

MIT
