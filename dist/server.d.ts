import { Server } from '@modelcontextprotocol/sdk/server/index.js';
interface Config {
    projectRoot: string;
    schemaFile: string;
    datasDir: string;
    mappings: Array<{
        pattern: string;
        definition: string;
    }>;
}
/** 解析配置 */
export declare function parseConfig(): Config;
export declare function createServer(inputConfig?: Config): Server;
export {};
//# sourceMappingURL=server.d.ts.map