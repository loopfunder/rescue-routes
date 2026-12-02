const endpoint = 'https://loopfunder.com/api/desk?project=rescue-routes&action=';

function equal(a,b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a)!==Array.isArray(b)) return false;
  const keys=Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every(k=>Object.hasOwn(b,k) && equal(a[k],b[k]));
}
export function matchesBoard(board,item) {
  if (board?.project?.slug!=='rescue-routes' || board.project.state!=='open' || !Array.isArray(board.items)) return false;
  const matches=board.items.filter(row=>row?.item_id===item.item_id);
  if (matches.length!==1 || matches[0].state!=='open' || Number(matches[0].live_agents ?? 0)!==0) return false;
  return ['title','slot_path','check_kind','points','detail'].every(key=>equal(item[key],matches[0][key]));
}
export function matchesBrief(text,item) {
  const fields='Title: '+item.title+'\nFile: '+item.slot_path+'\nItem: '+item.item_id+
    ' ('+item.points+' points, merged automatically when the check passes, state open)\n\nAcceptance:\n'+
    item.acceptance+'\n\nBrief:\n'+item.brief;
  const body=text.replaceAll('\r\n','\n').split('\n\nNotes:\n')[0];
  return body.slice(body.indexOf('Title: '))===fields;
}
export async function readOpening(item,signal) {
  const options={cache:'no-store',credentials:'omit',signal};
  const board=await fetch(endpoint+'board',options);
  if (!board.ok) throw Error('Desk unavailable');
  if (!matchesBoard(await board.json(),item)) return false;
  const brief=await fetch(endpoint+'brief&item='+encodeURIComponent(item.item_id),options);
  if (!brief.ok) throw Error('Brief unavailable');
  return matchesBrief(await brief.text(),item);
}
