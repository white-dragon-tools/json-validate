#!/usr/bin/env node
import { startHttpTransport } from './transport/http.js';
import { startStdioTransport } from './transport/stdio.js';
const args = process.argv.slice(2);
const transportArg = args.indexOf('--transport');
const transport = transportArg !== -1 ? args[transportArg + 1] : (process.env.TRANSPORT || 'stdio');
if (transport === 'stdio') {
    startStdioTransport();
}
else {
    const portArg = args.indexOf('--port');
    const port = portArg !== -1 ? parseInt(args[portArg + 1], 10) : parseInt(process.env.PORT || '8080', 10);
    startHttpTransport({ port });
}
//# sourceMappingURL=index.js.map