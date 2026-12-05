export const importColumns={preorders:['externalId','orderNumber','seller','product','quantity','unitPrice','currency','orderDate','purchaseShipping','discount','otherPurchaseFee','notes'],payments:['externalId','orderNumber','amount','paidOn','type','method','reference','notes']};
export function parseCsv(text){
 text=text.replace(/^\uFEFF/,'');let rows=[],row=[],cell='',quoted=false,closed=false;
 for(let i=0;i<text.length;i++){const c=text[i];if(quoted){if(c==='"'&&text[i+1]==='"'){cell+='"';i++;}else if(c==='"'){quoted=false;closed=true;}else cell+=c;}else if(c==='"'){if(cell||closed)throw Error('Invalid CSV quoting.');quoted=true;}else if(c===','||c==='\n'||c==='\r'){row.push(cell);cell='';closed=false;if(c!==','){if(c==='\r'&&text[i+1]==='\n')i++;rows.push(row);row=[];}}else{if(closed)throw Error('Invalid CSV quoting.');cell+=c;}}
 if(quoted)throw Error('Invalid CSV quoting.');if(cell||row.length||closed){row.push(cell);rows.push(row);}return rows;
}
export function importRows(matrix,kind){
 const [header,...values]=matrix;if(!header)throw Error('The file is empty.');const columns=header.map(v=>String(v??'').trim());
 if(new Set(columns).size!==columns.length||columns.some(k=>!importColumns[kind].includes(k))||!columns.includes('externalId'))throw Error('Use the template column names without duplicates.');
 const rows=values.filter(row=>row.some(v=>v!==null&&v!==undefined&&v!==''));if(!rows.length||rows.length>100)throw Error('Import between 1 and 100 rows at a time.');
 return rows.map(row=>{if(row.length>columns.length)throw Error('A row has too many columns.');return Object.fromEntries(columns.flatMap((name,i)=>{const v=row[i];return v===null||v===undefined||v===''?[]:[[name,v instanceof Date?v.toISOString().slice(0,10):String(v).trim()]];}));});
}
// Bound decompressed XLSX input before handing it to the spreadsheet parser.
export function checkXlsx(buffer){
 const view=new DataView(buffer);let total=0,entries=0;
 for(let i=0;i+46<=view.byteLength;i++){if(view.getUint32(i,true)!==0x02014b50)continue;const size=view.getUint32(i+24,true),flags=view.getUint16(i+8,true),n=view.getUint16(i+28,true),e=view.getUint16(i+30,true),c=view.getUint16(i+32,true);if(flags&1||size===0xffffffff)throw Error('Unsupported Excel file.');total+=size;entries++;if(total>10*1024*1024||entries>200)throw Error('The Excel workbook is too large.');i+=45+n+e+c;}if(!entries)throw Error('Use a valid .xlsx file.');
}
