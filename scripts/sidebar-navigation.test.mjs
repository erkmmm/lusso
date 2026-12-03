import test from 'node:test';
import assert from 'node:assert/strict';
import {visibleSidebarSections,sectionIsActive,sidebarGroupKey} from '../src/lib/sidebarNavigation.js';

test('every existing destination remains reachable exactly once',()=>{
 const expected=['/dashboard','/activity','/today','/customers','/jobs','/lusso-gpt','/inbox','/installers','/accounts','/calendar','/reviews','/priced-items','/product-docs','/imports','/content','/campaigns','/lead-sources','/growth','/employees','/settings'];
 const routes=visibleSidebarSections(true).flatMap(g=>g.items.map(i=>i.to));
 assert.equal(new Set(routes).size,20);assert.deepEqual([...routes].sort(),expected.sort());
});
test('manager-only accounts access stays hidden from other staff',()=>{
 assert.ok(!visibleSidebarSections(false).flatMap(g=>g.items).some(i=>i.to==='/accounts'));
 assert.equal(visibleSidebarSections(false).flatMap(g=>g.items).length,19);
});
test('nested routes reveal their group without matching similar route prefixes',()=>{
 const groups=visibleSidebarSections(true);
 assert.ok(sectionIsActive(groups.find(g=>g.id==='library'),'/priced-items/import-pdf'));
 assert.ok(sectionIsActive(groups.find(g=>g.id==='setup'),'/employees/staff-id'));
 assert.ok(!sectionIsActive(groups.find(g=>g.id==='setup'),'/employees-other'));
});
test('only unread or scheduled-work counts remain and group preferences are account scoped',()=>{
 assert.deepEqual([...new Set(visibleSidebarSections(true).flatMap(g=>g.items).map(i=>i.countKey).filter(Boolean))].sort(),['inboxUnread','todayInstalls']);
 assert.notEqual(sidebarGroupKey('a','library'),sidebarGroupKey('b','library'));
 assert.ok(!sidebarGroupKey('a','library').startsWith('lusso_'));
});
