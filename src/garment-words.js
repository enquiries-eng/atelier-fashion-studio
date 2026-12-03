// Picks the 3D shape from the words in "What is it?". Typed words win over the traced outline.
const WORDS=[['ballgown',/ball\s*-?gown|ballgown|\bgown\b|princess|crinoline|bridal|wedding/],['trousers',/trouser|pants|jeans|chino|slacks/],['tshirt',/t-?shirt|\btee\b|\btop\b|shirt|blouse/],['skirt',/skirt/],['column',/column|sheath|pencil|shift|slip dress|bodycon/],['aline',/a-?line|skater|fit and flare|dress/]];
export function templateFromText(text){const t=String(text).toLowerCase();for(const [k,re] of WORDS)if(re.test(t))return k;return '';}
