// Each field study is an original synthetic city. Distances are rectilinear blocks.
import { greedy } from './greedy.mjs';
import { evaluate } from './desk-check/schedule.mjs';

const wards = 'Aspen Birch Bramble Cedar Clover Copper Elm Fern Flint Hazel Juniper Laurel Linden Maple Moss Oak Reed Slate Spruce Willow'.split(' ');
// Commodity, starting minute, separation of donors and kitchens, kg per order,
// interval between releases, handling time, transit limit, vehicle capacity.
const profiles = [
  ['Oven district','Bread racks',390,8,9,1,1,38,38],
  ['Breakfast exchange','Breakfast trays',420,7,7,3,2,32,35],
  ['Orchard steps','Fruit cases',530,9,13,1,2,44,49],
  ['Quayside sheds','Dockside greens',455,10,9,2,1,36,41],
  ['Lunch arcade','Prepared lunches',640,7,8,4,2,33,38],
  ['Dairy walk','Chilled tubs',565,8,10,2,1,27,42],
  ['Garden allotments','Root vegetables',730,10,14,1,2,52,51],
  ['Supper hall','Supper pans',960,8,11,3,2,37,43],
  ['Mill lane','Grain sacks',800,9,15,2,1,50,52],
  ['Closing market','Mixed baskets',995,7,10,4,1,35,40],
];
function sampler(seed) {
  let state = seed;
  return n => {
    state = (Math.imul(1664525,state) + 1013904223) >>> 0;
    return Math.floor((state / 4294967296) * n);
  };
}
export function study(index) {
  if (!Number.isInteger(index) || index < 0 || index >= 200) throw Error('Unknown study');
  const ward = wards[Math.floor(index / profiles.length)];
  const [market,commodity,start,span,weight,wave,service,transit,capacity] = profiles[index % profiles.length];
  const t = (index + Math.floor(index / profiles.length)) % 3;
  const tier = ['starter','standard','showcase'][t];
  // Pin alternate city draws where the first draw lacked a qualifying fleet plan.
  const revision = [2,32,166,188].includes(index) ? 1 : 0;
  const random = sampler(738193 + index * 100003 + revision * 7919);
  const fleet = 3 + t*2 + random(4);
  const title = ward + ' ' + market;
  const city = {id:title.toLowerCase().replaceAll(' ','-'), title, commodity,
    description:'Route '+commodity.toLowerCase()+' from '+ward+' collection counters to receiving kitchens.',locations:[],volunteers:[],orders:[]};
  for (let i = 0; i < fleet; i++) {
    const offset = city.locations.length;
    const shift = start + random(24);
    const duration = 60 + random(19);
    const v = {id:'v'+String(i+1).padStart(2,'0'),home_loc:offset,capacity_kg:capacity+random(8),shift_window:[shift,shift+duration]};
    city.volunteers.push(v);
    const x = 2 + (i%4)*26, y = 2 + Math.floor(i/4)*26;
    const reflect = random(2);
    const coords = [[0,0],[1+random(3),1],[2+random(4),3],[1+random(4),5],
      [span+random(4),2],[span+random(5),5],[span-2+random(4),7+random(3)]];
    for (const [j,[dx,dy]] of coords.entries()) {
      const kind = j===0?'home':j<4?'donor':'pantry';
      city.locations.push({x:x+(reflect?dy:dx),y:y+(reflect?dx:dy),kind,name:ward+' '+['Depot','Counter','Hall','Yard','Kitchen','Pantry','Table'][j]+' '+(i+1)});
    }
    const count = 5+t+random(4);
    for (let j=0;j<count;j++) {
      const release = shift + wave*(j%5) + random(6);
      city.orders.push({id:'o'+String(city.orders.length+1).padStart(3,'0'),pickup_loc:offset+1+random(3),
        dropoff_loc:offset+4+random(3),weight_kg:weight+random(9),pickup_window:[release,Math.min(shift+duration-15,release+29+random(16))],
        dropoff_window:[release+5+random(9),shift+duration-3-random(8)],service_min:service+random(2),max_transit_min:transit+random(6)});
    }
  }
  const itemId = 'f'+(101+index);
  const base = evaluate({id:itemId,title:'Reference',notes:'Nearest feasible.',instance:city.id,routes:greedy(city)},city).stats;
  const spec = {instance:city.id,tier,return_home:true,min_rescued_kg:Math.ceil(base.kg*[1.06,1.13,1.22][t]),
    min_orders:Math.max(fleet,Math.ceil(base.completed*[1,1.04,1.1][t])),max_drive_min:Math.floor(base.drive*[0.99,0.96,0.93][t]),
    min_volunteers:Math.ceil(fleet*[0.6,0.75,0.9][t]),min_pooled:Math.ceil(fleet*[0.75,1,1.5][t]),min_slack:[1,3,7][t],min_distance_pct:[12,18,24][t]};
  const needs = [
    'Deliver at least '+spec.min_rescued_kg+' kg across '+spec.min_orders+' or more orders.',
    'Return at least '+spec.min_volunteers+' volunteers home within '+spec.max_drive_min+' driving minutes in total.',
    'Pool at least '+spec.min_pooled+' pickups and leave '+spec.min_slack+' minutes of transit slack on every delivery.',
    'Change at least '+spec.min_distance_pct+'% of order links and driven legs against peers. Use the higher slot floor.',
    'Reroute shared orders below that floor or for strict subsets of creator seed orders.',
  ];
  const conditions = [
    'Oven racks arrive in quick waves. Group nearby collections before returning to the breakfast rooms.',
    'Tray handoffs take time at both ends. Compare one larger load with two short rounds.',
    'Heavy fruit cases fill a vehicle quickly. Pair by total weight before choosing a pantry circuit.',
    'The sheds sit well back from the kitchens. Pool loads to limit repeated crossings.',
    'Lunch trays arrive in later waves. Compare waiting at a counter with leaving for an early delivery.',
    'Chilled tubs have the shortest transit limits. Test pickup order against the first tub’s delivery clock.',
    'Bulky roots travel a longer corridor. Weigh a fuller vehicle against the time left for its return.',
    'Supper pans need handling time at every stop. Check whether a late pickup still fits the drive home.',
    'Grain sacks are heavy. Separate incompatible loads before comparing the empty return legs.',
    'Stalls release baskets in waves. Try a later departure against a second collection loop.',
  ];
  const summary = city.description+' '+conditions[index % profiles.length]+' Fit '+city.orders.length+' offers around '+fleet+' depot shifts. The sequential dispatcher moves '+base.kg+' kg in '+base.drive+' driving minutes.';
  const effort = {minutes:[12,24,43][t]+2*(fleet-3)+Math.ceil(city.orders.length/12),model:['light','standard','heavy'][t],
    why:['Pair pickups, then check payloads and return times','Compare alternative pickup orders and remove long empty returns',
      'Search pooled stop permutations and balance weight against drive and cold-chain slack'][t]+' across '+fleet+' depots and '+city.orders.length+' offers.'};
  return {city,item:{item_id:itemId,title,brief:summary+' '+needs.join(' '),
    acceptance:'One new schedule up to 65,536 bytes. Follow docs/FORMAT.md. '+needs.join(' '),
    slot_path:'schedules/'+itemId+'.json',check_kind:'auto',points:[1,3,6][t],depends_on:[],spec,
    detail:{tier,summary,preview:'thumbs/slot-'+itemId+'.svg',effort, needs}}};
}
