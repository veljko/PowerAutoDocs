import type { ReadService } from '../../src/dataverse/exporter.js';
import type { MetadataService } from '../../src/dataverse/metadataRepository.js';
import type { JsonObject } from '../../src/dataverse/transport.js';

export const liveId = (n: number): string => `aaaaaaaa-0000-4000-8000-${String(n).padStart(12, '0')}`;
const label = (value: string) => ({ LocalizedLabels: [{ Label: value, LanguageCode: 1033 }] });

/** Entirely fictional API rows, never copied from an environment or an unpacked client solution. */
export function documentationFixture(): { service: ReadService; metadata: MetadataService; rows: Map<string, JsonObject>; paths: string[] } {
  const id = liveId, paths: string[] = [];
  const entity: JsonObject = { MetadataId: id(1), LogicalName: 'acme_widget', SchemaName: 'acme_Widget', DisplayName: label('Widget'), DisplayCollectionName: label('Widgets'),
    IsCustomEntity: true, IsActivity: false, IsManaged: false, Attributes: [{ MetadataId: id(2), EntityLogicalName: 'acme_widget', LogicalName: 'acme_name', SchemaName: 'acme_Name', DisplayName: label('Widget Name'),
      AttributeType: 'String', RequiredLevel: { Value: 'None' }, IsCustomAttribute: true, IsManaged: false, MaxLength: 100 }], OneToManyRelationships: [], ManyToManyRelationships: [],
    Privileges: [{ PrivilegeId: id(302), Name: 'prvReadacme_widget', PrivilegeType: 'Read' }] };
  const rows = new Map<string, JsonObject>([
    [`workflows(${id(29)})`, { workflowid: id(29), name: 'Fictional Notify Flow', category: 5, type: 1, statecode: 1,
      clientdata: JSON.stringify({ properties: { definition: { triggers: { manual: { type: 'Request', kind: 'Button', inputs: {} } }, actions: { Compose: { type: 'Compose', inputs: 'Hello' } } },
        connectionReferences: { dataverse: { connectionReferenceLogicalName: 'acme_dataverse' } } } }) }],
    [`workflows(${id(30)})`, { workflowid: id(30), name: 'Fictional Classic Process', category: 0, type: 1, statecode: 1, mode: 1, scope: 4, runas: 1, primaryentity: 'acme_widget',
      triggeroncreate: true, triggerondelete: false, ondemand: true, triggeronupdateattributelist: 'acme_name', xaml: '<Activity><Workflow><Sequence DisplayName="Update fictional widget"><SetEntityProperty Attribute="acme_name"/><UpdateEntity EntityName="acme_widget"/></Sequence></Workflow></Activity>' }],
    [`workflows(${id(31)})`, { workflowid: id(31), name: 'Fictional Rule', category: 2, type: 1, statecode: 0, primaryentity: 'acme_widget', processtriggerscope: 2, xaml: '<Activity><Workflow><ActivityReference AssemblyQualifiedName="ConditionSequence"><ActivityReference.Properties><Collection Key="Activities"><GetEntityProperty Attribute="acme_name"/><ActivityReference AssemblyQualifiedName="ConditionBranch"><ActivityReference.Properties><String Key="Description">Require a widget name</String><ActivityReference AssemblyQualifiedName="Composite"><ActivityReference.Properties><Collection Key="Activities"><Sequence><SetVisibility ControlId="acme_name" IsVisible="True"/></Sequence></Collection></ActivityReference.Properties></ActivityReference></ActivityReference.Properties></ActivityReference></Collection></ActivityReference.Properties></ActivityReference></Workflow></Activity>' }],
    [`workflows(${id(32)})`, { workflowid: id(32), name: 'Fictional Action', category: 3, type: 1, statecode: 1, primaryentity: 'acme_widget', mode: 0, scope: 1, runas: 0, xaml: '<Activity><Workflow><Activities/></Workflow></Activity>' }],
    [`webresourceset(${id(61)})`, { webresourceid: id(61), name: 'acme_script.js', displayname: 'Fictional Script', webresourcetype: 3, introducedversion: '1.0',
      content: Buffer.from('Acme.Widget = {\n/** Handles a fictional save. */\nonSave: async function(context) {}\n};').toString('base64'), dependencyxml: '<Dependencies><Dependency><Library name="acme_shared.js"/></Dependency></Dependencies>' }],
    [`pluginassemblies(${id(91)})`, { pluginassemblyid: id(91), name: 'Fictional.Assembly', version: '1.2.0.0', isolationmode: 2 }],
    [`plugintypes(${id(90)})`, { plugintypeid: id(90), name: 'Handler', typename: 'Different.Namespace.Handler', _pluginassemblyid_value: id(91) }],
    [`sdkmessageprocessingsteps(${id(92)})`, { sdkmessageprocessingstepid: id(92), name: 'Fictional Widget Handler', stage: 20, mode: 1, filteringattributes: 'acme_name',
      _eventhandler_value: id(90), _sdkmessageid_value: id(301), _sdkmessagefilterid_value: id(303) }],
    [`sdkmessageprocessingstepimages(${id(93)})`, { sdkmessageprocessingstepimageid: id(93), name: 'Before', imagetype: 0, attributes: 'acme_name', entityalias: 'pre', _sdkmessageprocessingstepid_value: id(92) }],
    [`sdkmessages(${id(301)})`, { sdkmessageid: id(301), name: 'Update' }],
    [`sdkmessagefilters(${id(303)})`, { sdkmessagefilterid: id(303), primaryobjecttypecode: 'acme_widget' }],
    [`roles(${id(20)})`, { roleid: id(20), name: 'Fictional Widget Reader', iscustomizable: { Value: true }, isautoassigned: 0 }],
    [`GlobalOptionSetDefinitions(${id(9)})`, { MetadataId: id(9), Name: 'acme_status', DisplayName: label('Fictional Status'), OptionSetType: 'Picklist', IsGlobal: true, Options: [{ Value: 10, Label: label('Ready') }] }],
    [`environmentvariabledefinitions(${id(380)})`, { environmentvariabledefinitionid: id(380), schemaname: 'acme_endpoint', displayname: 'Fictional Endpoint', type: 100000000, defaultvalue: 'https://default.example.test', isrequired: true }],
    [`environmentvariablevalues(${id(381)})`, { environmentvariablevalueid: id(381), _environmentvariabledefinitionid_value: id(380), statecode: 0, value: 'https://current.example.test' }],
    [`templates(${id(36)})`, { templateid: id(36), title: 'Fictional Notice', templatetypecode: 'global', languagecode: 1033, iscustomizable: { Value: true }, subject: 'Hello Widget', body: '<p>A fictional notice.</p>' }],
    [`appmodules(${id(80)})`, { appmoduleid: id(80), appmoduleidunique: id(801), uniquename: 'acme_operations', name: 'Fictional Operations', description: 'Fictional app', formfactor: 1, statecode: 0 }],
    [`settingdefinitions(${id(802)})`, { settingdefinitionid: id(802), uniquename: 'FictionalSetting' }],
    [`systemforms(${id(60)})`, { formid: id(60), name: 'Fictional Main Form', objecttypecode: 'acme_widget', type: 2, formactivationstate: 1, formxml: '<form><tabs/></form>' }],
    [`savedqueries(${id(26)})`, { savedqueryid: id(26), name: 'Fictional Active Widgets', returnedtypecode: 'acme_widget', querytype: 0, isquickfindquery: false, isdefault: true,
      fetchxml: '<fetch><entity name="acme_widget"><attribute name="acme_name"/></entity></fetch>', layoutxml: '<grid><row><cell name="acme_name"/></row></grid>' }],
    [`connectionreferences(${id(10142)})`, { connectionreferenceid: id(10142), connectionreferencelogicalname: 'acme_dataverse', connectionreferencedisplayname: 'Dataverse', connectorid: '/providers/Microsoft.PowerApps/apis/shared_commondataserviceforapps' }],
    [`powerpagesites(${id(12001)})`, { powerpagesiteid: id(12001), name: 'Fictional Portal', datamodelversion: '2', content: JSON.stringify({ defaultlanguage: id(12003), website_language: 1033 }) }],
    [`powerpagesitelanguages(${id(12003)})`, { powerpagesitelanguageid: id(12003), name: 'English', displayname: 'English', languagecode: 'en-US', lcid: 1033, _powerpagesiteid_value: id(12001) }],
  ]);
  const portalComponents = [1,2,3,4,5,6,7,8,9,10,11,12,13,15,17,18,27].map(type => ({ powerpagecomponentid: id(12010 + type), name: `Fictional Portal Component ${type}`,
    powerpagecomponenttype: type, _powerpagesiteid_value: id(12001), _powerpagesitelanguageid_value: id(12003),
    content: JSON.stringify({ partialurl: 'home', source: 'Fictional Liquid template', value: 'Fictional snippet', entityname: 'acme_widget', formname: 'Main',
      ...(type === 17 ? { view: `{${id(26).toUpperCase()}}`, views: JSON.stringify({ Views: [{ ViewId: `{${id(26).toUpperCase()}}` }] }) } : {}) }) }));
  rows.set(`powerpagecomponents(${id(12012)})`, portalComponents.find(c => c.powerpagecomponenttype === 2)!);
  const selected: [number, number][] = [[1,1],[2,2],[9,9],[20,20],[26,26],[29,29],[29,30],[29,31],[29,32],[36,36],[60,60],[61,61],[80,80],[90,90],[91,91],[92,92],[93,93],[380,380],[381,381],[10142,10142],[12001,12001],[12002,12012],[12003,12003]];
  const metadata: MetadataService = {
    async retrieveEntity(key) {
      paths.push(`metadata:${key}`);
      if ([id(1), 'acme_widget'].includes(key)) return entity;
      if (key === 'appsetting') return { EntitySetName: 'appsettings', PrimaryIdAttribute: 'appsettingid', Attributes: [{ LogicalName: 'value' }], ManyToOneRelationships: [
        { ReferencedEntity: 'appmodule', ReferencedAttribute: 'appmoduleidunique', ReferencingAttribute: 'appmoduleid' },
        { ReferencedEntity: 'settingdefinition', ReferencingAttribute: 'settingdefinitionid' }] };
      if (key === 'settingdefinition') return { EntitySetName: 'settingdefinitions', PrimaryIdAttribute: 'settingdefinitionid', Attributes: [{ LogicalName: 'uniquename' }] };
      throw new Error('Unexpected fictional metadata request');
    },
    async retrieveAttribute() { return (entity.Attributes as JsonObject[])[0]; },
    async retrieveRelationship() { throw new Error('Unexpected relationship request'); },
  };
  const service: ReadService = {
    async get(path) {
      paths.push(path);
      if (path.startsWith('RetrieveRolePrivilegesRole(')) return { RolePrivileges: [{ PrivilegeId: id(302), Depth: 'Global' }] };
      if (path.startsWith('RetrieveAllEntities(')) return { EntityMetadata: [entity] };
      const row = rows.get(path.split('?')[0]);
      if (!row) throw new Error('Unexpected fictional record request');
      const result = structuredClone(row);
      const targets: Record<string, string> = { eventhandler: 'plugintype' };
      for (const key of Object.keys(result)) {
        const match = /^_(.+)_value$/.exec(key);
        if (match) result[`${key}@Microsoft.Dynamics.CRM.lookuplogicalname`] = targets[match[1]] ?? match[1].replace(/id$/, '');
      }
      return result;
    },
    async list(path) {
      paths.push(path);
      if (path.startsWith('solutions?')) return [{ solutionid: id(100), uniquename: 'AcmeDemo', friendlyname: 'Acme Demo', version: '1.0', ismanaged: false, publisherid: { uniquename: 'Acme', friendlyname: 'Acme', customizationprefix: 'acme' } }];
      if (path.startsWith('solutioncomponents?')) return selected.map(([type, value]) => ({ componenttype: type, objectid: id(value), rootcomponentbehavior: 1, _solutionid_value: id(100) }));
      if (path.startsWith('EntityDefinitions?')) return ['powerpagesite', 'powerpagecomponent', 'powerpagesitelanguage'].map((name, index) => ({ LogicalName: name, EntitySetName: `${name}s`, PrimaryIdAttribute: `${name}id`, PrimaryNameAttribute: 'name', ObjectTypeCode: 12001 + index }));
      if (path.startsWith('plugintypes?')) return [structuredClone(rows.get(`plugintypes(${id(90)})`)!)];
      if (path.startsWith('sdkmessageprocessingstepimages?')) return [structuredClone(rows.get(`sdkmessageprocessingstepimages(${id(93)})`)!)];
      if (path.includes('/roleprivileges_association?')) return [{ privilegeid: id(302), name: 'prvReadacme_widget', accessright: 1 }];
      if (path.startsWith('environmentvariablevalues?')) return [structuredClone(rows.get(`environmentvariablevalues(${id(381)})`)!)];
      if (path.startsWith('appmodulecomponents?')) return [{ appmodulecomponentid: id(804), componenttype: 1, objectid: id(1), _appmoduleidunique_value: id(801) }];
      if (path.includes('/appmoduleroles_association?')) return [structuredClone(rows.get(`roles(${id(20)})`)!)];
      if (path.startsWith('appsettings?')) return [{ appsettingid: id(803), value: 'true', _settingdefinitionid_value: id(802), _appmoduleid_value: id(801) }];
      if (path.startsWith('powerpagecomponents?')) return structuredClone(portalComponents);
      if (path.startsWith('powerpagesitelanguages?')) return [structuredClone(rows.get(`powerpagesitelanguages(${id(12003)})`)!)];
      if (path.startsWith('fileattachments?')) return [{ fileattachmentid: id(805), _objectid_value: id(12013), mimetype: 'image/png', regardingfieldname: 'filecontent' }];
      throw new Error('Unexpected fictional collection request');
    },
  };
  return { service, metadata, rows, paths };
}
