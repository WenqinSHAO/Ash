import http from "node:http";
import https from "node:https";
import {BlockList,isIP,type LookupFunction} from "node:net";
import dns from "node:dns";

// Unlike search and page fetch, an image import makes a direct request from
// Studio. Apply the same exclusions to literal IPs and actual socket targets
// (including DNS results) on every hop. Never reuse an unchecked connection.
const excluded=new BlockList();
for(const [network,bits] of [
  ["0.0.0.0",8],["10.0.0.0",8],["100.64.0.0",10],["127.0.0.0",8],
  ["169.254.0.0",16],["172.16.0.0",12],["192.0.0.0",24],["192.0.2.0",24],
  ["192.168.0.0",16],["198.18.0.0",15],["198.51.100.0",24],["203.0.113.0",24],
  ["224.0.0.0",3],
] as const)excluded.addSubnet(network,bits);
for(const [network,bits] of [
  ["::",96],["64:ff9b::",96],["64:ff9b:1::",48],["100::",64],["4000::",2],["8000::",1],["2001:db8::",32],["2002::",16],["2001::",32],
] as const)excluded.addSubnet(network,bits,"ipv6");

function privateAddress(ip:string) {
  return excluded.check(ip,isIP(ip)===6?"ipv6":"ipv4");
}

// Resolve in the connection's own lookup. A preflight check followed by a
// separate fetch could connect to a different address.
const lookup:LookupFunction=(host,options,done)=>{
  dns.lookup(host,{...options,all:true},(error,addresses)=>{
    if(error)return done(error,[]);
    const allowed=addresses.filter(row=>!privateAddress(row.address));
    if(!allowed.length)return done(Error("local/private network URLs are not allowed."),[]);
    if(options.all)done(null,allowed);
    else done(null,allowed[0].address,allowed[0].family);
  });
};

const limit=5*1024*1024;

export async function downloadImage(url:URL):Promise<Buffer> {
  const signal=AbortSignal.timeout(15000);
  for(let hop=0;hop<=3;hop++) {
    if(url.protocol!=="http:" && url.protocol!=="https:")throw Error("only http/https URLs are allowed.");
    if(url.username || url.password)throw Error("URL must not contain credentials.");
    const host=url.hostname.replace(/^\[|\]$|\.$/g,"");
    if(host==="localhost" || host.endsWith(".localhost") ||
      (isIP(host) && privateAddress(host)))
      throw Error("local/private network URLs are not allowed.");
    const transport=url.protocol==="https:"?https:http;
    const res=await new Promise<http.IncomingMessage>((resolve,reject)=>{
      transport.get(url,{agent:false,signal,lookup,
        headers:{"User-Agent":"Ash-Studio/0.1 (public image import)",Accept:"image/*"}},resolve).on("error",reject);
    });
    try {
      const status=res.statusCode;
      if(status && [301,302,303,307,308].includes(status) && res.headers.location) {
        url=new URL(res.headers.location,url);
        continue;
      }
      if(status!==200)throw Error("image URL returned HTTP "+status+".");
      if(Number(res.headers["content-length"])>limit)throw Error("image is larger than 5 MB.");
      const chunks:Buffer[]=[];
      let size=0;
      for await(const chunk of res) {
        size+=chunk.length;
        if(size>limit)throw Error("image is larger than 5 MB.");
        chunks.push(chunk);
      }
      return Buffer.concat(chunks,size);
    } finally {res.destroy()}
  }
  throw Error("Too many redirects. Use a direct image URL.");
}
