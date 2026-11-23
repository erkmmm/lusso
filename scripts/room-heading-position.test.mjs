import test from 'node:test';
import assert from 'node:assert/strict';
import {roomHeadingPosition} from '../src/lib/roomHeadingPosition.js';
test('heading follows the room beyond its first item and yields at the room end',()=>{
 const box={anchorTop:-300,endBottom:600,top:58,height:44,left:22,width:600};
 assert.deepEqual(roomHeadingPosition(box),{top:58,left:22,width:600});
 assert.equal(roomHeadingPosition({...box,endBottom:80}).top,36);
 assert.equal(roomHeadingPosition({...box,endBottom:58}),null);
 assert.equal(roomHeadingPosition({...box,anchorTop:100}),null);
});
