// Read only display dimensions and orientation. No EXIF content enters chat.
// Unknown formats or malformed metadata leave framing unspecified.
export function photoSize(b:Buffer):[number,number]|undefined {
  const size=(w:number,h:number):[number,number]|undefined=>w && h ? [w,h] : undefined;
  if(b.length<24)return;
  if(b.readUInt32BE(0)===0x89504e47 && b.toString("ascii",12,16)==="IHDR")
    return size(b.readUInt32BE(16),b.readUInt32BE(20));
  if(b.toString("ascii",0,3)==="GIF")return size(b.readUInt16LE(6),b.readUInt16LE(8));
  if(b.toString("ascii",0,4)==="RIFF" && b.toString("ascii",8,12)==="WEBP") {
    const kind=b.toString("ascii",12,16);
    if(kind==="VP8X" && b.length>=30)return size(1+b.readUIntLE(24,3),1+b.readUIntLE(27,3));
    if(kind==="VP8 " && b.length>=30 && b.readUIntBE(23,3)===0x9d012a)
      return size(b.readUInt16LE(26)&16383,b.readUInt16LE(28)&16383);
    if(kind==="VP8L" && b.length>=25 && b[20]===47) {
      const bits=b.readUInt32LE(21);
      return size(1+(bits&16383),1+((bits>>>14)&16383));
    }
    return;
  }
  if(b.readUInt16BE(0)!==0xffd8)return;
  let swap=false;
  for(let i=2;i+4<=b.length && b[i]===255;) {
    if(b[i+1]===255){i++;continue}
    const marker=b[i+1],length=b.readUInt16BE(i+2),end=i+2+length;
    if(marker===0xda || marker===0xd9 || length<2 || end>b.length)return;
    if(marker===0xe1 && length>=16 && b.toString("ascii",i+4,i+10)==="Exif\0\0") {
      const t=b.subarray(i+10,end);
      const little=t.toString("ascii",0,2)==="II";
      const u16=(offset:number)=>little?t.readUInt16LE(offset):t.readUInt16BE(offset);
      const u32=(offset:number)=>little?t.readUInt32LE(offset):t.readUInt32BE(offset);
      const start=u32(4);
      if(u16(2)===42 && start+2<=t.length) {
        const n=u16(start);
        for(let j=0,p=start+2;j<n && p+12<=t.length;j++,p+=12) {
          if(u16(p)===274 && u16(p+2)===3 && u32(p+4)===1)swap=u16(p+8)>=5 && u16(p+8)<=8;
        }
      }
    }
    if([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(marker) && length>=8) {
      const h=b.readUInt16BE(i+5),w=b.readUInt16BE(i+7);
      return swap?size(h,w):size(w,h);
    }
    i=end;
  }
}
