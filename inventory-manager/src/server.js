import { createApp } from './app.js';
import { createOllamaService } from './services/ollamaService.js';
import { createInventoryClientService } from './services/inventoryClientService.js';
import { createInventoryTools } from './tools/inventoryTools.js';
import { createAgentRunnerService } from './services/agentRunner.js';
import { createInventoryAgentService } from './services/inventoryAgent/inventoryAgentService.js';
import { createSupplierConfig } from './config/suppliers.js';
import { createSupplierClientService } from './services/supplierClientService.js';
import { createSupplierTools } from './tools/supplierTools.js';
import { createSupplierAgentService } from './services/supplierAgent/supplierAgentService.js';
import { createRouterAgentService } from './services/routerAgent/routerAgentService.js';
import { createFaqDocumentService } from './services/faqDocumentService.js';
import { createFaqTools } from './tools/faqTools.js';
import { createFaqAgentService } from './services/faqAgent/faqAgentService.js';
const ollamaService = createOllamaService();
const agentRunner = createAgentRunnerService({ ollamaService });
const suppliers = createSupplierConfig();
const supplierNames = suppliers.map((supplier) => supplier.name);
const inventoryAgent = createInventoryAgentService({ agentRunner, tools: createInventoryTools({ inventoryClient: createInventoryClientService() }) });
const supplierAgent = createSupplierAgentService({ ollamaService, supplierNames, tools: createSupplierTools({ supplierClient: createSupplierClientService({ suppliers }) }) });
const faqAgent = createFaqAgentService({ ollamaService, tools: createFaqTools({ faqDocumentService: createFaqDocumentService() }) });
const agentRegistry = { delegate_to_inventory_agent: inventoryAgent, delegate_to_supplier_agent: supplierAgent, delegate_to_faq_agent: faqAgent };
const routerAgent = createRouterAgentService({ ollamaService, agentRegistry, supplierNames,
  onWorkerError: (worker, error) => console.error(`${worker.name} request failed: ${error.message}`)
});
const server = createApp({ agent: routerAgent }).listen(Number(process.env.INVENTORY_MANAGER_PORT || 4002), '127.0.0.1', () => console.log('Inventory and supplier manager ready.'));
process.on('SIGINT', () => server.close()); process.on('SIGTERM', () => server.close());
