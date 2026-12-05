import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

/** Fictional XML written into a caller-owned temporary directory. */
export function writeMixedPublisherSolution(root: string): void {
  const write = (parts: string[], content: string) => {
    const file = join(root, ...parts);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content);
  };
  write(['Other', 'Solution.xml'], `<ImportExportXml><SolutionManifest>
    <UniqueName>MixedDemo</UniqueName><Version>1.0.0.0</Version><Managed>0</Managed>
    <LocalizedNames><LocalizedName description="Mixed Demo" languagecode="1033" /></LocalizedNames>
    <Publisher><UniqueName>FictionalPublisher</UniqueName><CustomizationPrefix>manifest</CustomizationPrefix>
      <LocalizedNames><LocalizedName description="Fictional Publisher" languagecode="1033" /></LocalizedNames>
    </Publisher></SolutionManifest></ImportExportXml>`);
  for (const [logicalName, displayName] of [['sol1_parent', 'Parent'], ['sol2_child', 'Child'], ['sol10_other', 'Other']]) {
    write(['Entities', logicalName, 'Entity.xml'], `<Entity><Name LocalizedName="${displayName}">${logicalName}</Name>
      <EntityInfo><entity><attributes><attribute><LogicalName>${logicalName}_name</LogicalName>
        <Type>string</Type><IsCustomField>1</IsCustomField><RequiredLevel>none</RequiredLevel>
        <displaynames><displayname description="${displayName} Name" languagecode="1033" /></displaynames>
      </attribute></attributes></entity></EntityInfo></Entity>`);
  }
  write(['Other', 'Relationships', 'mixed.xml'], `<EntityRelationships>
    <EntityRelationship Name="sol2_parent_child"><EntityRelationshipType>OneToMany</EntityRelationshipType>
      <ReferencedEntityName>sol1_parent</ReferencedEntityName><ReferencingEntityName>sol2_child</ReferencingEntityName>
      <ReferencingAttributeName>SoL2_parentid</ReferencingAttributeName></EntityRelationship>
    <EntityRelationship Name="sol10_other_child"><EntityRelationshipType>OneToMany</EntityRelationshipType>
      <ReferencedEntityName>sol10_other</ReferencedEntityName><ReferencingEntityName>sol2_child</ReferencingEntityName>
      <ReferencingAttributeName>sol10_otherid</ReferencingAttributeName></EntityRelationship>
  </EntityRelationships>`);
  write(['Roles', 'mixed.xml'], `<Role id="fictional-role" name="Mixed Role"><RolePrivileges>
    <RolePrivilege name="prvCreatesol1_Parent" level="Global" />
    <RolePrivilege name="prvReadSoL2_Child" level="Basic" />
    <RolePrivilege name="prvReadsol10_Other" level="Basic" />
    <RolePrivilege name="prvReadaccount" level="Basic" />
  </RolePrivileges></Role>`);
  for (const prefix of ['sol1', 'sol2', 'sol10']) {
    write(['OptionSets', `${prefix}_priority.xml`], `<optionset Name="${prefix}_priority" localizedName="${prefix} Priority">
      <OptionSetType>picklist</OptionSetType><IsGlobal>1</IsGlobal><options><option value="1">
      <labels><label description="Normal" languagecode="1033" /></labels></option></options></optionset>`);
  }
  write(['AppModules', 'MixedHub', 'AppModule.xml'], `<AppModule><UniqueName>MixedHub</UniqueName>
    <LocalizedNames><LocalizedName description="Mixed Hub" languagecode="1033" /></LocalizedNames>
    <AppModuleComponents>
      <AppModuleComponent type="1" schemaName="sol1_Parent" />
      <AppModuleComponent type="1" schemaName="SoL2_Child" />
      <AppModuleComponent type="1" schemaName="sol10_Other" />
      <AppModuleComponent type="1" schemaName="account" />
    </AppModuleComponents></AppModule>`);
}
