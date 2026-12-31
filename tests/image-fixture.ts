import type {TestContext} from "node:test";
import https from "node:https";
import {Readable} from "node:stream";
import {EventEmitter} from "node:events";

export function stubImage(t:TestContext,reply:(url:URL)=>Buffer|string) {
  t.mock.method(https,"get",(url:URL,_options:unknown,resolve:(value:unknown)=>void)=>{
    const data=reply(url);
    const redirect=typeof data==="string";
    const stream=Readable.from(redirect?[]:[data]);
    resolve(Object.assign(stream,{statusCode:redirect?302:200,headers:redirect?{location:data}:{}}));
    return new EventEmitter();
  });
}
