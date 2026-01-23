import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import Ajv from 'ajv';
import addFormats from 'ajv-formats';
import * as fs from 'fs';
import * as path from 'path';
let config;
const validators = new Map();
let schemaLoaded = false;
let ajv;
let rawSchema;
/** 从 vscode-json-schemas.json 解析 mappings */
function parseVscodeSchemas(vscodeSchemaPath) {
    const content = fs.readFileSync(vscodeSchemaPath, 'utf-8');
    const vscodeConfig = JSON.parse(content);
    const mappings = [];
    for (const schema of vscodeConfig['json.schemas']) {
        // 只处理 datas 目录下的 json 文件
        const jsonMatch = schema.fileMatch.find(m => m.includes('datas/') && m.endsWith('.json'));
        if (!jsonMatch)
            continue;
        // 跳过使用内联 schema 而非 url 的条目
        if (!schema.url)
            continue;
        // 从 url 提取 definition 名称: ./configs/schema/definitions/i-buff-data.schema.json -> IBuffDataDataFile
        const match = schema.url.match(/definitions\/(.+)\.schema\.json$/);
        if (!match)
            continue;
        // 转换文件名到 definition 名称: i-buff-data -> IBuffDataDataFile
        const fileName = match[1];
        const definition = fileName
            .split('-')
            .map(part => part.charAt(0).toUpperCase() + part.slice(1))
            .join('') + 'DataFile';
        // 提取目录模式: datas/buff/**/*.json -> buff/
        const patternMatch = jsonMatch.match(/datas\/([^*]+)/);
        if (patternMatch) {
            mappings.push({ pattern: patternMatch[1], definition });
        }
    }
    return mappings;
}
/** 解析配置 */
export function parseConfig() {
    // PROJECT_ROOT 支持相对路径，默认为当前工作目录
    const projectRoot = path.resolve(process.env.PROJECT_ROOT || process.cwd());
    const schemaFile = process.env.SCHEMA_FILE || 'configs/schema/schema.json';
    const datasDir = process.env.DATAS_DIR || 'configs/datas';
    const vscodeSchemaFile = process.env.VSCODE_SCHEMA_FILE || 'configs/schema/vscode-json-schemas.json';
    // 从 vscode-json-schemas.json 自动解析 mappings
    const vscodeSchemaPath = path.join(projectRoot, vscodeSchemaFile);
    let mappings = [];
    if (fs.existsSync(vscodeSchemaPath)) {
        mappings = parseVscodeSchemas(vscodeSchemaPath);
        console.error(`[json-validate] Loaded ${mappings.length} mappings from ${vscodeSchemaFile}`);
    }
    return { projectRoot, schemaFile, datasDir, mappings };
}
/** 加载并编译所有 schema */
function loadSchemas() {
    if (schemaLoaded)
        return;
    const schemaPath = path.join(config.projectRoot, config.schemaFile);
    console.error(`[json-validate] Loading schema from ${schemaPath}`);
    if (!fs.existsSync(schemaPath)) {
        throw new Error(`Schema file not found: ${schemaPath}`);
    }
    const schemaContent = fs.readFileSync(schemaPath, 'utf-8');
    rawSchema = JSON.parse(schemaContent);
    ajv = new Ajv.default({
        allErrors: true,
        verbose: true,
        strict: false,
        validateFormats: true
    });
    addFormats.default(ajv);
    ajv.addSchema(rawSchema, 'main');
    // 预编译每个 definition 的验证器
    for (const mapping of config.mappings) {
        try {
            const refSchema = { $ref: `main#/definitions/${mapping.definition}` };
            validators.set(mapping.definition, ajv.compile(refSchema));
            console.error(`[json-validate] Compiled: ${mapping.definition}`);
        }
        catch (err) {
            console.error(`[json-validate] Failed to compile ${mapping.definition}: ${err}`);
        }
    }
    schemaLoaded = true;
    console.error(`[json-validate] Schema loaded, ${validators.size} validators ready`);
}
/** 根据文件路径获取对应的验证器 */
function getValidator(filePath) {
    const normalizedPath = filePath.replace(/\\/g, '/');
    for (const mapping of config.mappings) {
        if (normalizedPath.includes(mapping.pattern)) {
            const validator = validators.get(mapping.definition);
            if (validator) {
                return { validator, definition: mapping.definition };
            }
        }
    }
    return null;
}
/** 解析文件路径 */
function resolveFilePath(inputPath) {
    const normalized = inputPath.replace(/\\/g, '/');
    const datasPath = path.join(config.projectRoot, config.datasDir);
    if (path.isAbsolute(normalized)) {
        return normalized;
    }
    if (normalized.startsWith(config.datasDir) || normalized.startsWith('configs/')) {
        return path.join(config.projectRoot, normalized);
    }
    return path.join(datasPath, normalized);
}
function convertError(error) {
    return {
        path: error.instancePath || '/',
        keyword: error.keyword,
        message: error.message || 'Validation failed',
        params: error.params,
        schemaPath: error.schemaPath
    };
}
/** 解析 $ref 引用 */
function resolveRef(schema) {
    if (schema.$ref && typeof schema.$ref === 'string') {
        // #/definitions/Xxx -> Xxx
        const refMatch = schema.$ref.match(/#\/definitions\/(.+)$/);
        if (refMatch) {
            const refDef = rawSchema.definitions?.[refMatch[1]];
            if (refDef) {
                return { ...refDef, _ref: refMatch[1] };
            }
        }
    }
    return schema;
}
/** 获取类型描述 */
function getTypeDescription(schema) {
    if (schema._ref) {
        return `$ref(${schema._ref})`;
    }
    if (schema.enum) {
        return `enum[${schema.enum.join(', ')}]`;
    }
    if (schema.type) {
        if (schema.type === 'array' && schema.items) {
            const items = schema.items;
            const itemType = items.$ref
                ? `$ref(${items.$ref.replace('#/definitions/', '')})`
                : items.type || 'unknown';
            return `array<${itemType}>`;
        }
        return schema.type;
    }
    if (schema.oneOf || schema.anyOf) {
        return 'union';
    }
    return 'unknown';
}
export function createServer(inputConfig) {
    config = inputConfig || parseConfig();
    loadSchemas();
    const server = new Server({ name: 'json-validate', version: '1.0.0' }, { capabilities: { tools: {} } });
    server.setRequestHandler(ListToolsRequestSchema, async () => ({
        tools: [
            {
                name: 'validate',
                description: '验证 JSON 配置文件。传入文件路径，自动匹配 schema 并验证。',
                inputSchema: {
                    type: 'object',
                    properties: {
                        path: {
                            type: 'string',
                            description: '文件路径，如 buff/burning.json'
                        }
                    },
                    required: ['path']
                }
            },
            {
                name: 'validate_batch',
                description: '批量验证目录下所有 JSON 文件',
                inputSchema: {
                    type: 'object',
                    properties: {
                        directory: {
                            type: 'string',
                            description: '目录路径，如 buff'
                        }
                    },
                    required: ['directory']
                }
            },
            {
                name: 'fix',
                description: '验证并返回错误详情和当前内容，用于修复',
                inputSchema: {
                    type: 'object',
                    properties: {
                        path: {
                            type: 'string',
                            description: '文件路径'
                        }
                    },
                    required: ['path']
                }
            },
            {
                name: 'describe',
                description: '查看 definition 的 schema 定义，包括字段说明、类型、枚举值等',
                inputSchema: {
                    type: 'object',
                    properties: {
                        definition: {
                            type: 'string',
                            description: 'definition 名称，如 IBuffDataDataFile，或目录名如 buff'
                        },
                        property: {
                            type: 'string',
                            description: '可选，查看特定属性的详细定义'
                        }
                    },
                    required: ['definition']
                }
            },
            {
                name: 'list_schemas',
                description: '列出所有支持的 schema 类型和对应的目录',
                inputSchema: {
                    type: 'object',
                    properties: {}
                }
            }
        ]
    }));
    server.setRequestHandler(CallToolRequestSchema, async (request) => {
        const { name, arguments: args } = request.params;
        switch (name) {
            case 'validate': {
                const { path: inputPath } = args;
                const filePath = resolveFilePath(inputPath);
                if (!fs.existsSync(filePath)) {
                    return {
                        content: [{ type: 'text', text: JSON.stringify({ ok: false, error: `File not found: ${filePath}` }, null, 2) }]
                    };
                }
                const result = getValidator(filePath);
                if (!result) {
                    return {
                        content: [{ type: 'text', text: JSON.stringify({ ok: false, error: `No schema mapping for: ${filePath}` }, null, 2) }]
                    };
                }
                const content = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
                const valid = result.validator(content);
                return {
                    content: [{
                            type: 'text',
                            text: JSON.stringify({
                                ok: true,
                                path: filePath,
                                schema: result.definition,
                                valid,
                                errors: valid ? [] : (result.validator.errors || []).map(convertError)
                            }, null, 2)
                        }]
                };
            }
            case 'validate_batch': {
                const { directory } = args;
                let dirPath = directory.replace(/\\/g, '/');
                const datasPath = path.join(config.projectRoot, config.datasDir);
                if (!path.isAbsolute(dirPath)) {
                    if (dirPath.startsWith(config.datasDir) || dirPath.startsWith('configs/')) {
                        dirPath = path.join(config.projectRoot, dirPath);
                    }
                    else {
                        dirPath = path.join(datasPath, dirPath);
                    }
                }
                if (!fs.existsSync(dirPath)) {
                    return {
                        content: [{ type: 'text', text: JSON.stringify({ ok: false, error: `Directory not found: ${dirPath}` }, null, 2) }]
                    };
                }
                const results = [];
                const files = fs.readdirSync(dirPath, { recursive: true });
                for (const file of files) {
                    if (!file.endsWith('.json'))
                        continue;
                    const filePath = path.join(dirPath, file);
                    const validatorResult = getValidator(filePath);
                    if (!validatorResult)
                        continue;
                    try {
                        const content = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
                        const valid = validatorResult.validator(content);
                        results.push({
                            file: file.toString(),
                            valid,
                            errors: valid ? undefined : (validatorResult.validator.errors || []).map(convertError)
                        });
                    }
                    catch (err) {
                        results.push({
                            file: file.toString(),
                            valid: false,
                            errors: [{ path: '/', keyword: 'parse', message: `Parse error: ${err}`, params: {}, schemaPath: '' }]
                        });
                    }
                }
                const passed = results.filter(r => r.valid).length;
                const failed = results.filter(r => !r.valid).length;
                return {
                    content: [{
                            type: 'text',
                            text: JSON.stringify({
                                ok: true,
                                directory: dirPath,
                                summary: { total: results.length, passed, failed },
                                results: results.filter(r => !r.valid)
                            }, null, 2)
                        }]
                };
            }
            case 'fix': {
                const { path: inputPath } = args;
                const filePath = resolveFilePath(inputPath);
                if (!fs.existsSync(filePath)) {
                    return {
                        content: [{ type: 'text', text: JSON.stringify({ ok: false, error: `File not found: ${filePath}` }, null, 2) }]
                    };
                }
                const result = getValidator(filePath);
                if (!result) {
                    return {
                        content: [{ type: 'text', text: JSON.stringify({ ok: false, error: `No schema mapping for: ${filePath}` }, null, 2) }]
                    };
                }
                let content;
                try {
                    content = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
                }
                catch (err) {
                    return {
                        content: [{ type: 'text', text: JSON.stringify({ ok: false, error: `Parse error: ${err}` }, null, 2) }]
                    };
                }
                const valid = result.validator(content);
                if (valid) {
                    return {
                        content: [{ type: 'text', text: JSON.stringify({ ok: true, message: 'File is already valid', path: filePath }, null, 2) }]
                    };
                }
                const errors = (result.validator.errors || []).map(convertError);
                return {
                    content: [{
                            type: 'text',
                            text: JSON.stringify({
                                ok: true,
                                path: filePath,
                                schema: result.definition,
                                valid: false,
                                errors,
                                currentContent: content,
                                suggestion: 'Review errors and fix the JSON content accordingly'
                            }, null, 2)
                        }]
                };
            }
            case 'list_schemas': {
                return {
                    content: [{
                            type: 'text',
                            text: JSON.stringify({
                                ok: true,
                                projectRoot: config.projectRoot,
                                schemaFile: config.schemaFile,
                                datasDir: config.datasDir,
                                mappings: config.mappings
                            }, null, 2)
                        }]
                };
            }
            case 'describe': {
                const { definition: input, property } = args;
                // 支持目录名查找 definition
                let definitionName = input;
                const mapping = config.mappings.find(m => m.definition === input ||
                    m.pattern.replace(/\/$/, '') === input ||
                    m.pattern.includes(input + '/'));
                if (mapping) {
                    definitionName = mapping.definition;
                }
                const def = rawSchema.definitions?.[definitionName];
                if (!def) {
                    // 列出可用的 definitions
                    const available = config.mappings.map(m => `${m.pattern.replace(/\/$/, '')} -> ${m.definition}`);
                    return {
                        content: [{
                                type: 'text',
                                text: JSON.stringify({
                                    ok: false,
                                    error: `Definition not found: ${input}`,
                                    available
                                }, null, 2)
                            }]
                    };
                }
                // 如果指定了 property，返回该属性的详细定义
                if (property) {
                    const properties = def.properties;
                    const propDef = properties?.[property];
                    if (!propDef) {
                        const availableProps = properties ? Object.keys(properties) : [];
                        return {
                            content: [{
                                    type: 'text',
                                    text: JSON.stringify({
                                        ok: false,
                                        error: `Property not found: ${property}`,
                                        availableProperties: availableProps
                                    }, null, 2)
                                }]
                        };
                    }
                    // 解析 $ref 引用
                    const resolved = resolveRef(propDef);
                    return {
                        content: [{
                                type: 'text',
                                text: JSON.stringify({
                                    ok: true,
                                    definition: definitionName,
                                    property,
                                    schema: resolved
                                }, null, 2)
                            }]
                    };
                }
                // 返回整个 definition 的概要
                const properties = def.properties;
                const required = def.required;
                const summary = {};
                if (properties) {
                    for (const [key, value] of Object.entries(properties)) {
                        const prop = value;
                        const resolved = resolveRef(prop);
                        summary[key] = {
                            type: getTypeDescription(resolved),
                            description: resolved.description || undefined,
                            required: required?.includes(key) || false
                        };
                    }
                }
                return {
                    content: [{
                            type: 'text',
                            text: JSON.stringify({
                                ok: true,
                                definition: definitionName,
                                description: def.description,
                                properties: summary,
                                required: required || []
                            }, null, 2)
                        }]
                };
            }
            default:
                return {
                    content: [{
                            type: 'text',
                            text: JSON.stringify({ ok: false, error: `Unknown tool: ${name}` }, null, 2)
                        }]
                };
        }
    });
    return server;
}
//# sourceMappingURL=server.js.map