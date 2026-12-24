import test from 'node:test';
import assert from 'node:assert/strict';
import {text,entityRows,inventoryRows,causeGroups,stageRows,stageStripStatus,checkpointAge,tableEvidenceRows,serviceEvidenceRows,migrationTree,diagnosticItems,progressText,serviceIndicatorState,serviceIndicatorLabels} from '../src/migration-control-model.js';
test('unknown values remain unknown while confirmed zero remains zero',()=>{assert.equal(text(null),'Нет данных');assert.equal(text(undefined),'Нет данных');assert.equal(text(0),'0');});
test('data outcomes only use migration stage and preserve unknown counters',()=>{const report={runs:[{service:'clients',mode:'inspect',tables:[{table_name:'users',total:99}]},{service:'clients',mode:'migrate',tables:[{table_name:'users',total:null,source_outcomes:{metadata_only:7}}]}]};assert.equal(entityRows(report).length,1);assert.equal(entityRows(report)[0].total,null);assert.equal(entityRows(report,'employees').length,0);});
test('inventory deduplicates snapshots by service and includes unknown fields',()=>{const inventory={service:'clients',tables:[{name:'legacy',columns:[{name:'unexpected',mapping:{fate:'unmapped'}}]}]};assert.equal(inventoryRows({inventory:[inventory,inventory,null]}).length,1);assert.equal(inventoryRows({inventory:[inventory]})[0].mapping.fate,'unmapped');});
test('groups are independent of paged errors and examples limited to three',()=>{const report={root_cause_groups:Array.from({length:31},(_,i)=>({service:'clients',code:`C${i}`,count:201})),runs:[{service:'clients',diagnostics:{items:Array.from({length:205},(_,i)=>({code:'C0',legacy_id:i}))}}]};assert.equal(causeGroups(report).length,31);assert.equal(causeGroups(report)[0].count,201);assert.equal(causeGroups(report)[0].examples.length,3);assert.equal(causeGroups(report,'vacations').length,0);});
test('stages include dry-run contract and no synthetic success for unregistered stage',()=>{const rows=stageRows({services:['clients'],runs:[{service:'clients',mode:'dry-run',status:'completed'}]},null);assert.equal(rows.find(row=>row.mode==='dry-run').status,'completed');assert.equal(rows.find(row=>row.mode==='validate').known,false);});
test('conflicted preflight is visible as failure rather than an empty step',()=>{
 const step=stageRows({services:['clients'],runs:[{service:'clients',mode:'dry-run',status:'conflicts'}]},null).find(row=>row.mode==='dry-run');
 assert.equal(stageStripStatus(step),'failed');
});
test('diskette age uses compatible checkpoints, including a global fallback',()=>{
 const now=Date.parse('2026-11-01T12:00:00Z');
 const points={clients:[{scope:'clients',compatible:false,created_at:'2026-11-01T11:00:00Z'}],
  all:[{scope:'all',compatible:true,created_at:'2026-11-01T10:00:00Z'}]};
 assert.equal(checkpointAge(points,'clients',now).stale,false);
 assert.equal(checkpointAge(points,'all',now).stale,false);
 assert.equal(checkpointAge({},'clients',now).stale,true);
 assert.equal(checkpointAge(points,'clients',now+86400001).stale,true);
});
test('live counters replace queued archived stage and snapshot remains a separate stage',()=>{const rows=stageRows({scope:'clients',services:['clients'],phase:'snapshot',status:'running',runs:[{service:'clients',mode:'migrate',status:'running',tables:[{total:10,processed_count:4}]}]},{runs:[{service:'clients',mode:'migrate',status:'queued',tables:[]}]});assert.equal(rows[0].mode,'snapshot');assert.equal(rows[0].status,'running');const migrate=rows.find(row=>row.mode==='migrate');assert.equal(migrate.status,'running');assert.equal(migrate.run.total,10);assert.equal(migrate.run.processed_count,4);});

test('explicit field rules classify tables without guessing from zero counters',()=>{
 const inventory={service:'clients',complete:true,tables:[
  {name:'clients',total:10,columns:[{name:'title',mapping:{fate:'direct'}},{name:'mystery',mapping:{fate:'unmapped'}}]},
  {name:'notes',total:4,columns:[{name:'body',mapping:{fate:'metadata_only'}}]},
  {name:'legacy_unknown',total:0,columns:[{name:'x',mapping:{fate:'unmapped'}}]},
 ]};
 const rows=tableEvidenceRows({inventory:[inventory],runs:[]});
 assert.equal(rows.find(row=>row.table_name==='clients').expectation.status,'expected');
 assert.equal(rows.find(row=>row.table_name==='clients').expectation.decision_complete,false);
 assert.equal(rows.find(row=>row.table_name==='notes').expectation.status,'excluded');
 assert.equal(rows.find(row=>row.table_name==='legacy_unknown').expectation.status,'undocumented');
 assert.equal(rows.find(row=>row.table_name==='legacy_unknown').total,0);
 assert.equal(rows.find(row=>row.table_name==='legacy_unknown').state,'unknown');
});
test('service summary only counts unprocessed rows for explicitly expected tables',()=>{
 const report={inventory:[{service:'clients',complete:true,tables:[
  {name:'clients',total:10,expectation:{status:'expected'},columns:[]},
  {name:'notes',total:40,expectation:{status:'excluded'},columns:[]},
  {name:'mystery',total:7,expectation:{status:'undocumented'},columns:[]},
 ]}],runs:[{service:'clients',mode:'migrate',tables:[
  {table_name:'clients',total:10,expectation:{status:'expected'},source_outcomes:{unprocessed:3}},
  {table_name:'notes',total:40,expectation:{status:'excluded'},source_outcomes:{unprocessed:40}},
  {table_name:'mystery',total:7,expectation:{status:'undocumented'},source_outcomes:{unprocessed:7}},
 ]}]};
 const row=serviceEvidenceRows(report,{services:['clients'],service_results:[]})[0];
 assert.equal(row.expected_unprocessed,3);
 assert.equal(row.excluded_tables,1);
 assert.equal(row.undocumented_tables,1);
});
test('stages distinguish proven not-started from an unregistered unknown stage',()=>{
 const failed={services:['clients'],service_results:[{service:'clients',status:'failed',stage:'migrate'}],runs:[{service:'clients',mode:'migrate',status:'failed'}]};
 const rows=stageRows(failed,null);
 assert.equal(rows.find(row=>row.mode==='validate').status,'not_started');
 assert.equal(rows.find(row=>row.mode==='validate').known,true);
 assert.equal(rows.find(row=>row.mode==='dry-run').status,'unknown');
 assert.equal(rows.find(row=>row.mode==='dry-run').known,false);
});

test('UTC database timestamps and explicit UTC timestamps display the same instant', async () => {
 const {dateText}=await import('../src/migration-control-model.js');
 assert.equal(dateText('2026-01-01 00:00:00'),dateText('2026-01-01T00:00:00Z'));
});
// This suite also runs inside migration-web, which intentionally contains no System sources.
// The actual System import and route are exercised by migration-control.browser.cjs
// with MIGRATION_EMBEDDED=1 against the System build.
test('Migration mounts the single Control view in standalone and System',async()=>{
 const {readFile}=await import('node:fs/promises');
 const read=relative=>readFile(new URL(relative,import.meta.url),'utf8');
 const [facade,workspace,navigation]=await Promise.all([
  read('../src/MigrationConsole.vue'),read('../src/MigrationWorkspace.vue'),
  read('../src/navigation.js')]);
 assert.match(facade,/<MigrationControl :auth="auth"\/>/);
 assert.doesNotMatch(facade,/MigrationConsoleLegacy|UiTabs/);
 assert.match(workspace,/<MigrationControl :auth="auth"\/>/);
 assert.doesNotMatch(workspace,/MigrationConsoleLegacy/);
 assert.doesNotMatch(navigation,/Пульт переноса/);
 assert.match(navigation,/href:'\/migration\/control\/'/);
 // The standalone Migration Docker image deliberately ships only migration,
 // auth and shared UI. The embedded System path is also verified by the
 // dedicated System browser scenario when its sources are available.
 const {existsSync}=await import('node:fs');
 const systemFile=new URL('../../system/src/main.js',import.meta.url);
 if(existsSync(systemFile)){
  const system=await read('../../system/src/main.js');
  assert.doesNotMatch(system,/label:'Пульт переноса'/);
  // Embedded System owns its routes through Vue Router, rather than pathname listeners.
  const systemRoutes=await read('../../system/src/routes.js');
  assert.match(system,/router\.currentRoute/);
  assert.match(systemRoutes,/migration\/control/);
 }
});

test('tree binds root, services and tables to one selected operation only',()=>{
 const operation={id:'100',services:['employees','clients'],scope:'all',status:'partial',service_results:[]};
 const report={operation:{id:'100'},coverage:{semantic_complete:false,expected_unprocessed_rows:3},
  inventory:[{service:'employees',complete:true,tables:[{name:'employees',total:10,columns:[{name:'name',mapping:{fate:'direct'}}]}]}],
  runs:[{service:'employees',mode:'migrate',tables:[{table_name:'employees',total:10,processed_count:7,source_outcomes:{unprocessed:3}}]}],
  root_cause_groups:[{service:'employees',table:'employees',stage:'migrate',severity:'error',code:'BAD',count:24,affected_rows:8}]};
 const root=migrationTree(report,operation);
 assert.equal(root.id,'100');assert.equal(root.services.length,2);
 const employee=root.services.find(x=>x.service==='employees');
 assert.equal(employee.issues.errors,24);
 assert.equal(employee.entities[0].issues.errors,24);
 assert.equal(employee.entities[0].processed,7);
 assert.equal(root.issues.errors,24);
 assert.equal(root.coverage.expected_unprocessed_rows,3);
 const other=migrationTree({operation:{id:'99'},inventory:[],runs:[],root_cause_groups:[]},{id:'99',services:['clients'],status:'failed'});
 assert.equal(other.id,'99');assert.equal(other.services.length,1);assert.equal(other.issues.errors,0);
 assert.equal(other.services[0].entities.length,0);
});
test('tree does not infer zero or progress when migrate report is absent',()=>{
 const root=migrationTree({inventory:[{service:'clients',complete:true,tables:[{name:'clients',total:120,columns:[]}]}],runs:[]},{id:'104',services:['clients'],status:'failed'});
 const row=root.services[0].entities[0];
 assert.equal(row.total,120);
 assert.equal(row.processed,null);
 assert.equal(row.issues.errors,0);
 assert.equal(progressText(row.processed,row.total),'Обработано: нет данных / 120');
 assert.equal(progressText(959,null),'Обработано: 959 / нет данных');
 assert.equal(progressText(7198,7962),'Обработано: 7 198 / 7 962 (90%)');
 assert.equal(progressText(0,0),'Обработано: 0 / 0');
});
test('all 24 individual diagnostic events can be displayed for clicked entity only',()=>{
 const items=Array.from({length:24},(_,i)=>({table:'employees',code:'BAD',severity:'error',legacy_id:String(i),message:'synthetic error '+i}));
 const report={root_cause_groups:[{service:'employees',table:'employees',code:'BAD',stage:'migrate',severity:'error',count:24}],
 runs:[{service:'employees',mode:'migrate',run_id:12,diagnostics:{items}},
       {service:'clients',mode:'migrate',run_id:13,diagnostics:{items:[{table:'employees',code:'BAD',severity:'error',legacy_id:'other'}]}}]};
 const rows=diagnosticItems(report,{service:'employees',table:'employees',severity:'error'});
 assert.equal(rows.length,24);
 assert.equal(rows[0].run_id,12);
 assert.equal(diagnosticItems(report,{service:'clients',table:'employees',severity:'error'}).length,0);
});

test('last archived migration distinguishes stale from missing or fresh, and global uses oldest', async()=>{
 const {lastMigrationAge}=await import('../src/migration-control-model.js');
 const now=Date.parse('2026-10-22T12:00:00Z');
 const fresh=now/1000-3600;
 const old=now/1000-90000;
 const rows={employees:{at:fresh,status:'completed'},vacations:{at:fresh,status:'completed'},
   clients:{at:fresh,status:'partial'},timesheets:{at:old,status:'completed'}};
 assert.equal(lastMigrationAge(rows,'clients',now).stale,false);
 assert.equal(lastMigrationAge(rows,'timesheets',now).stale,true);
 assert.equal(lastMigrationAge(rows,'all',now).stale,true);
 assert.match(lastMigrationAge(rows,'all',now).title,/Таймшиты/);
 assert.equal(lastMigrationAge({clients:{at:fresh}},'all',now).known,false);
 assert.equal(lastMigrationAge({clients:{at:fresh}},'all',now).stale,false);
 assert.equal(lastMigrationAge({},'clients',now).known,false);
});

test('manual checkpoint controls and text report replace implicit backup/JSON download',async()=>{
 const {readFile}=await import('node:fs/promises');
 const read=relative=>readFile(new URL(relative,import.meta.url),'utf8');
 const [control,tree,admin]=await Promise.all([
   read('../src/MigrationControl.vue'),read('../src/MigrationControlTree.vue'),
   read('../src/MigrationAdministration.vue'),
 ]);
 assert.match(tree,/emit\('backups','all'\)/);
 assert.match(tree,/emit\('report','all'\)/);
 assert.match(tree,/emit\('backups',svc\.service\)/);
 assert.match(tree,/emit\('report',svc\.service\)/);
 assert.match(tree,/mctrl-backup-icon--stale/);
 assert.doesNotMatch(tree,/Последняя запись:/);
 assert.match(tree,/>Отчёт<\/UiButton>/);
 assert.doesNotMatch(control,/JSON-отчёт|async function download\(/);
 assert.doesNotMatch(control,/Перед записью создаётся точка отката/);
 assert.match(admin,/backupScope/);
 assert.match(admin,/confirmation\.value!=='RESTORE '/);
});

test('service indicator reflects proven outcomes and does not report absent stages as success',()=>{
 const operation={status:'running',current_service:'timesheets',runs:[{service:'timesheets',status:'running'}]};
 assert.equal(serviceIndicatorState({service:'timesheets',status:'unknown'},operation),'running');
 assert.equal(serviceIndicatorState({service:'clients',status:'unknown'},operation),'waiting');
 assert.equal(serviceIndicatorState({service:'employees',status:'completed'},operation),'success');
 assert.equal(serviceIndicatorState({service:'timesheets',status:'failed'},operation),'failed');
 assert.equal(serviceIndicatorState({service:'timesheets',status:'partial'},{status:'failed'}),'failed');
 assert.equal(serviceIndicatorState({service:'timesheets',status:'queued'},{status:'running',current_service:'clients'}),'waiting');
 assert.match(serviceIndicatorLabels.running,/выполняется/i);
});

test('per-service stage strip keeps unknown, active, failed and skipped stages distinct',async()=>{
 const {stageRows,stageStripStatus,stageStripTooltip}=await import('../src/migration-control-model.js');
 const op={id:'11',scope:'clients',status:'running',current_service:'clients',phase:'dry-run',
  services:['clients'],runs:[],snapshot_ids:{clients:'95'}};
 const current=stageRows(op,null,'clients');
 assert.equal(current.filter(r=>r.mode==='snapshot').length,1);
 assert.equal(current.filter(r=>r.mode!=='snapshot').length,4);
 assert.equal(stageStripStatus(current.find(r=>r.mode==='inspect')),'unknown');
 assert.equal(stageStripStatus(current.find(r=>r.mode==='dry-run')),'running');
 assert.match(stageStripTooltip(current.find(r=>r.mode==='dry-run')),/Проверка переноса.*Выполняется/);
 const failed=stageRows({id:'12',scope:'clients',status:'failed',services:['clients'],
  service_results:[{service:'clients',stage:'migrate',status:'failed'}]},null,'clients');
 assert.equal(stageStripStatus(failed.find(r=>r.mode==='validate')),'skipped');
 assert.equal(stageStripStatus(failed.find(r=>r.mode==='inspect')),'unknown');
 assert.equal(stageStripStatus({mode:'migrate',known:true,status:'failed'}),'failed');
 assert.equal(stageStripStatus({mode:'inspect',known:true,status:'completed'}),'completed');
});


test('migration control keeps stages and uses five summary columns',async()=>{
 const {readFileSync}=await import('node:fs');
 const {fileURLToPath}=await import('node:url');
 const {resolve,dirname}=await import('node:path');
 const source=readFileSync(resolve(dirname(fileURLToPath(import.meta.url)),'../src/MigrationControlTree.vue'),'utf8');
 assert.match(source,/Ошибки \/ предупреждения/);
 assert.doesNotMatch(source,/Без результата<\/th>/);
 assert.equal((source.match(/<col class=/g)||[]).length,5);
 assert.match(source,/mctrl-tree-status-stages/);
 assert.doesNotMatch(source,/:data-service="svc\.service"/);
 assert.doesNotMatch(source,/serviceIndicatorState\(svc,operation\)/);
});


test('migration service stages use compact icons without repeated status labels',async()=>{
 const {readFileSync}=await import('node:fs');
 const {fileURLToPath}=await import('node:url');
 const {resolve,dirname}=await import('node:path');
 const source=readFileSync(resolve(dirname(fileURLToPath(import.meta.url)),'../src/MigrationControlTree.vue'),'utf8');
 assert.match(source,/mctrl-tree-stage-state-icon/);
 assert.match(source,/mctrl-tree-visually-hidden/);
 assert.doesNotMatch(source,/stageTitles\[step.mode\].* — /);
});


test('service stages render under service title and completeness is not repeated as status',async()=>{
 const {readFileSync}=await import('node:fs');
 const {fileURLToPath}=await import('node:url');
 const {resolve,dirname}=await import('node:path');
 const html=readFileSync(resolve(dirname(fileURLToPath(import.meta.url)),'../src/MigrationControlTree.vue'),'utf8');
 const row=html.split('<tr class="mctrl-tree-service">')[1].split('</tr>')[0];
 assert.ok(row.indexOf('mctrl-tree-status-stages')<row.indexOf('</th>'),'stages are in name column');
 assert.match(row,/v-if="activeService\(svc\.service\)"/);
 assert.match(row,/mctrl-service-state/);
 assert.doesNotMatch(row,/mctrl-tree-status-cell/);
 assert.doesNotMatch(row,/svc\.evidence_status/);
});


test('disposable Clients/Timesheets reset is previewed and explicitly confirmed',async()=>{
 const {readFileSync}=await import('node:fs');
 const {fileURLToPath}=await import('node:url');
 const {resolve,dirname}=await import('node:path');
 const source=readFileSync(resolve(dirname(fileURLToPath(import.meta.url)),'../src/MigrationControl.vue'),'utf8');
 assert.match(source,/Очистить Clients \/ Timesheets/);
 assert.match(source,/execute:false/);
 assert.match(source,/execute:true,ack:'DISCARD_CLIENTS_TIMESHEETS'/);
 assert.match(source,/resetAcknowledged/);
 assert.match(source,/Не запускайте новую миграцию/);
});


test('mobile migration interface retains report completeness but omits table column',async()=>{
 const {readFileSync}=await import('node:fs');
 const {fileURLToPath}=await import('node:url');
 const {resolve,dirname}=await import('node:path');
 const root=resolve(dirname(fileURLToPath(import.meta.url)),'../src');
 const tree=readFileSync(resolve(root,'MigrationControlTree.vue'),'utf8');
 const view=readFileSync(resolve(root,'MigrationControl.vue'),'utf8');
 const css=readFileSync(resolve(root,'migration-control.css'),'utf8');
 assert.doesNotMatch(tree,/<th scope="col">Полнота<\/th>/);
 assert.equal((tree.match(/<col class=/g)||[]).length,5);
 assert.match(tree,/colspan="5"/);
 assert.match(tree,/report\?\.coverage\?\.semantic_complete/);
 assert.match(view,/mctrl-operation-details/);
 assert.match(view,/<Teleport :to="toolbarHost"/);
 assert.match(tree,/<tbody ref="summary" class="mctrl-tree-summary">/);
 assert.match(css,/\.mctrl-tree-summary\{position:sticky/);
 assert.match(css,/100dvh/);
});


test('connection verification buttons do not accidentally submit the save form',async()=>{
 const {readFile}=await import('node:fs/promises');
 const source=await readFile(new URL('../src/MigrationAdministration.vue',import.meta.url),'utf8');
 assert.match(source,/<form class="mctrl-admin-form" @submit\.prevent="run\('save'\)">/);
 for(const action of ['verify','reachability','inspect','dry-run','delete']) {
  assert.match(source,new RegExp('<UiButton\\s+type="button"[^>]*@click="run\\(\\\''+action+'\\\'\\)"'),action+' must never submit connection form');
 }
});

test('scoped reports never leak other service groups or reuse global report',async()=>{
 const {scopedReportText}=await import('../src/migration-control-model.js');
 const operation={id:'201',services:['clients','timesheets'],status:'partial'};
 const report={operation,chat_summary:'Global includes both Clients and Timesheets',runs:[
  {service:'clients',mode:'migrate',status:'partial',run_id:50},
  {service:'timesheets',mode:'migrate',status:'completed',run_id:51},
 ],root_cause_groups:[
  {service:'clients',table:'rates',code:'PROTECTED_TERM_CHANGE',severity:'error',count:1,message:'Ставка защищена'},
  {service:'timesheets',table:'timesheets',code:'PRIVATE_TIMESHEETS_CODE',severity:'warning',count:5},
 ]};
 const clients=scopedReportText(report,operation,'clients');
 assert.match(clients,/PROTECTED_TERM_CHANGE/);
 assert.doesNotMatch(clients,/PRIVATE_TIMESHEETS_CODE|Global includes both/);
 assert.match(scopedReportText(report,operation,'timesheets'),/PRIVATE_TIMESHEETS_CODE/);
 assert.equal(scopedReportText(report,operation,'all'),report.chat_summary);
 assert.equal(scopedReportText(report,{id:'202'},'clients'),'','stale report cannot be read as another operation');
 assert.equal(scopedReportText(report,operation,'employees'),'','no invented report for a service absent from operation');
});

test('protected rate reconciliation exposes only fixed changed field labels',async()=>{
 const {protectedTermFieldLabels,scopedReportText}=await import('../src/migration-control-model.js');
 assert.deepEqual(protectedTermFieldLabels({changed_fields:['hourly_rate','valid_to','private_data']}),['ставка за час','дата окончания условия']);
 assert.deepEqual(protectedTermFieldLabels({changed_fields:'hourly_rate'}),[]);
 const operation={id:'370',services:['clients']};
 const report={operation,runs:[{service:'clients',mode:'migrate',status:'partial',run_id:384}],
   root_cause_groups:[{service:'clients',table:'rates',code:'PROTECTED_TERM_CHANGE',severity:'error',message:'Сверьте снимок',count:1,
     examples:[{context:{changed_fields:['hourly_rate','valid_to','private_data']}}]}]};
 const text=scopedReportText(report,operation,'clients');
 assert.match(text,/Изменились: ставка за час, дата окончания условия/);
 assert.doesNotMatch(text,/private_data/);
});
