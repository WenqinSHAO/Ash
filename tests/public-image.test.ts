import test from "node:test";
import assert from "node:assert/strict";
import dns from "node:dns";
import {downloadImage} from "../src/agent/public-image.ts";
import {stubImage} from "./image-fixture.ts";

test("image redirects recheck host and protocol, and streams have a size bound",async t=>{
  stubImage(t,url=>{
    if(url.pathname==="/photo")return "/redirect";
    if(url.pathname==="/redirect")return "http://[::ffff:127.0.0.1]/local";
    if(url.pathname==="/loop")return "/loop";
    if(url.pathname==="/file")return "file:///local";
    return Buffer.alloc(5*1024*1024+1);
  });
  const image=(path:string)=>downloadImage(new URL("https://example.com/"+path));
  await assert.rejects(image("photo"),/private network/);
  await assert.rejects(image("file"),/http\/https/);
  await assert.rejects(image("loop"),/redirects/);
  await assert.rejects(image("oversize"),/5 MB/);
});

test("image connections filter the actual DNS answer",async t=>{
  t.mock.method(dns,"lookup",(_name:string,_opts:unknown,done:Function)=>done(null,[{address:"10.1.1.1",family:4}]));
  await assert.rejects(downloadImage(new URL("https://example.invalid/image")),/private network/);
});
