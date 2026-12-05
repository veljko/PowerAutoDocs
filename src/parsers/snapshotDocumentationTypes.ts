import type { ValidatedDocumentation } from '../dataverse/documentationTypes.js';
import type {
  FlowModel, ClassicWorkflowModel, BusinessRuleModel, PluginAssemblyModel, WebResourceModel,
  SecurityRoleModel, GlobalChoiceModel, EnvironmentVariableModel, EmailTemplateModel,
  ModelDrivenAppModel, PowerPagesModel, TableModel,
} from '../ir/index.js';
import type { ResolvedComponentRecordDoc } from '../dataverse/contracts.js';
import type { DocGenConfig } from '../config/schema.js';

export interface DocumentationCollections {
  flows: FlowModel[];
  classicWorkflows: ClassicWorkflowModel[];
  businessRules: BusinessRuleModel[];
  pluginAssemblies: PluginAssemblyModel[];
  webResources: WebResourceModel[];
  securityRoles: SecurityRoleModel[];
  globalChoices: GlobalChoiceModel[];
  environmentVariables: EnvironmentVariableModel[];
  emailTemplates: EmailTemplateModel[];
  modelDrivenApps: ModelDrivenAppModel[];
  powerPages: PowerPagesModel[];
}

/** undefined means this family does not support the record; {} means supported but disabled by config. */
export type SnapshotDocumentationAdapter = (
  record: ResolvedComponentRecordDoc,
  config: DocGenConfig,
  tables: TableModel[],
  validated?: ValidatedDocumentation,
) => Partial<DocumentationCollections> | undefined;
