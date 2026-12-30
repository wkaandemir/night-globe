// Made-up people for the "People" mode of the demo (demo/people.js). Nobody here is real: names are put
// together from lists of common names, faces are small drawings. The same seed gives the same people.
import { mulberry32 } from './randomUsers.js';

const list = (words) => words.split(' ');
// first names, last names, first and last index of SKIN
const NAMES = {
  tr: [list('Elif Deniz Zeynep Kerem Defne Emre Aylin Barış Ece Onur Selin Tuna Asya Mert Leyla Can Nehir Bora Derya Ozan İpek Efe Melis Umut'), list('Yılmaz Kaya Demir Çelik Şahin Aydın Arslan Koç Kurt Özkan Polat Tekin'), 0, 2],
  eu: [list('Anna Luca Marta Jonas Clara Hugo Nina Mateo Ines Oskar Lea Emil'), list('Moreau Rossi Weber Novak Silva Lindgren Costa Meyer Kowalski Papadakis'), 0, 1],
  en: [list('Grace Leo Maya Sam Ruby Owen Chloe Theo Zoe Miles Ivy Jack'), list('Bennett Clarke Hayes Morgan Reed Walsh Carter Brooks Quinn Foster'), 0, 4],
  ar: [list('Layla Omar Nour Karim Salma Tariq Yasmin Hadi Rania Sami'), list('Haddad Mansour Nasser Farouk Saleh Aziz Khalil Rahman'), 1, 3],
  af: [list('Amara Kofi Zuri Tunde Ayo Wanjiru Sipho Ada Jabari Nia'), list('Okafor Mwangi Diallo Mensah Ndlovu Abebe Otieno Bello'), 3, 4],
  as: [list('Asha Rohan Priya Arjun Mei Kenji Yuna Hiro Lin Jun Sora Anika'), list('Sharma Patel Tanaka Kim Chen Sato Park Nair Wong Suzuki'), 0, 2],
  la: [list('Sofía Diego Camila Mateus Lucía Rafael Valentina Tomás Isabel Bruno'), list('García Souza Romero Vargas Lima Castro Herrera Rojas'), 0, 3],
};
/** Names that may come with a beard. */
const BEARDS = new Set(list('Kerem Emre Barış Onur Mert Can Bora Ozan Umut Luca Jonas Hugo Mateo Oskar Emil Leo Owen Theo Miles Jack Omar Karim Tariq Hadi Sami Kofi Tunde Sipho Jabari Rohan Arjun Diego Mateus Rafael Tomás Bruno'));
// name, lat, lon, people, names
const CITIES = [
  ['İstanbul', 41.01, 28.98, 24, 'tr'], ['Ankara', 39.93, 32.86, 13, 'tr'], ['İzmir', 38.42, 27.14, 11, 'tr'],
  ['Antalya', 36.9, 30.71, 7, 'tr'], ['Bursa', 40.19, 29.06, 6, 'tr'], ['Konya', 37.87, 32.49, 5, 'tr'],
  ['Adana', 37.0, 35.32, 5, 'tr'], ['Gaziantep', 37.07, 37.38, 5, 'tr'], ['Trabzon', 41.0, 39.72, 4, 'tr'],
  ['Eskişehir', 39.78, 30.52, 4, 'tr'], ['Samsun', 41.29, 36.33, 3, 'tr'], ['Kayseri', 38.73, 35.48, 3, 'tr'],
  ['Diyarbakır', 37.91, 40.24, 3, 'tr'], ['Erzurum', 39.9, 41.27, 2, 'tr'], ['Van', 38.5, 43.38, 2, 'tr'],
  ['Athens', 37.98, 23.73, 5, 'eu'], ['Rome', 41.9, 12.5, 7, 'eu'], ['Paris', 48.86, 2.35, 9, 'eu'],
  ['Berlin', 52.52, 13.4, 9, 'eu'], ['Madrid', 40.42, -3.7, 6, 'eu'], ['Lisbon', 38.72, -9.14, 4, 'eu'],
  ['Amsterdam', 52.37, 4.9, 5, 'eu'], ['Stockholm', 59.33, 18.07, 3, 'eu'], ['Warsaw', 52.23, 21.01, 4, 'eu'],
  ['Bucharest', 44.43, 26.1, 3, 'eu'], ['Tbilisi', 41.72, 44.79, 3, 'eu'], ['London', 51.51, -0.13, 12, 'en'],
  ['Dublin', 53.35, -6.26, 3, 'en'], ['New York', 40.71, -74.01, 12, 'en'], ['Toronto', 43.65, -79.38, 5, 'en'],
  ['San Francisco', 37.77, -122.42, 6, 'en'], ['Sydney', -33.87, 151.21, 5, 'en'], ['Cairo', 30.04, 31.24, 7, 'ar'],
  ['Beirut', 33.89, 35.5, 3, 'ar'], ['Dubai', 25.2, 55.27, 5, 'ar'], ['Casablanca', 33.57, -7.59, 4, 'ar'],
  ['Nairobi', -1.29, 36.82, 5, 'af'], ['Lagos', 6.52, 3.38, 6, 'af'], ['Cape Town', -33.92, 18.42, 4, 'af'],
  ['Addis Ababa', 9.03, 38.74, 3, 'af'], ['Mumbai', 19.08, 72.88, 8, 'as'], ['Delhi', 28.61, 77.21, 7, 'as'],
  ['Singapore', 1.35, 103.82, 5, 'as'], ['Tokyo', 35.68, 139.65, 9, 'as'], ['Seoul', 37.57, 126.98, 6, 'as'],
  ['Mexico City', 19.43, -99.13, 7, 'la'], ['São Paulo', -23.55, -46.63, 8, 'la'], ['Buenos Aires', -34.6, -58.38, 5, 'la'],
];
const SAYS = [
  'Anyone up for chess on Sunday?', 'Looking for a running partner, early mornings.', 'I can teach guitar. Who wants to learn?',
  'Starting a small film club, join us.', 'Trading a film camera for a bike.', 'Who comes hiking this weekend?',
  'Our band needs a drummer.', 'My first winter in this city. Coffee?', 'Learning Spanish, looking for someone to talk to.',
  'Our garden has far too many tomatoes.', 'Board games on Friday, two seats left.', 'Does anyone here repair old radios?',
  'Swimming at sunrise tomorrow.', 'I bake bread every Saturday. Want some?', 'Is there a book club around here?',
  'Building a small boat, help is welcome.', 'Clear sky tonight, I have a telescope.', 'Who wants to paint a wall with me?',
  'Sharing a studio, one desk is free.', 'Teach me your best recipe.', 'Photo walk in the old town at six.',
  'Table tennis at any level.', 'We sing on Tuesdays, no experience needed.', 'Looking for the best tea in town.',
];
const DOES = [
  'Carpenter', 'Nurse', 'Jazz pianist', 'Baker', 'Bus driver', 'Architect', 'Student', 'Teacher', 'Gardener', 'Translator',
  'Potter', 'Web developer', 'Photographer', 'Biologist', 'Tailor', 'Cook', 'Librarian', 'Electrician', 'Illustrator', 'Sailor',
];
const SKIN = ['#f3cfae', '#e3b083', '#c58a58', '#96603b', '#6d4329'];
const HAIR = ['#1c1a1c', '#3a2519', '#674226', '#a66e35', '#d8b574', '#92939a'];
const CLOTH = ['#d9583b', '#e0a13a', '#3f7d6b', '#3d6a9e', '#8a4f7d', '#e8e2d5', '#2f3640'];
const GROUND = ['#f0d9b5', '#bfd8d2', '#c9d3ea', '#f2c6b4', '#d8d2e6', '#cfdcae'];

/** A small drawn face as an SVG data URL. `bearded`: this one may have a beard. */
export function drawFace(random, skins = SKIN, bearded = false) {
  const pick = (from) => from[Math.floor(random() * from.length)];
  const skin = pick(skins), hair = pick(HAIR), cloth = pick(CLOTH), ground = pick(GROUND);
  const cut = Math.floor(random() * 5);
  const behind = [
    '', `<path d="M27 44q0-27 21-27t21 27v30H27z" fill="${hair}"/>`, `<circle cx="48" cy="15" r="9" fill="${hair}"/>`, '',
    `<circle cx="48" cy="36" r="27" fill="${hair}"/>`,
  ][cut];
  const top = [
    `<path d="M30 40q-2-21 18-21t18 21q-6-10-18-10t-18 10z" fill="${hair}"/>`,
    `<path d="M30 43q0-23 18-23t18 23q-4-13-15-15-12 6-21 15z" fill="${hair}"/>`,
    `<path d="M30 40q0-20 18-20t18 20q-8-9-18-9t-18 9z" fill="${hair}"/>`,
    `<path d="M29 39q3-23 25-20 13 2 12 20-5-8-14-10-11 7-23 10z" fill="${hair}"/>`,
    `<path d="M30 38q3-16 18-16t18 16q-9-6-18-6t-18 6z" fill="${hair}"/>`,
  ][cut];
  const beard = bearded && random() < 0.5 ? `<path d="M31 46q1 19 17 19t17-19q-4 8-17 8t-17-8z" fill="${hair}"/>` : '';
  const glasses = random() < 0.22 ? '<g fill="none" stroke="#26262b" stroke-width="1.6"><circle cx="41" cy="43" r="5.4"/><circle cx="55" cy="43" r="5.4"/><path d="M46.4 43h3.2"/></g>' : '';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96"><rect width="96" height="96" fill="${ground}"/>${behind}`
    + `<ellipse cx="48" cy="99" rx="35" ry="27" fill="${cloth}"/><path d="M40 56h16v15q-8 8-16 0z" fill="${skin}"/><path d="M40 60q8 7 16 0v4q-8 7-16 0z" opacity=".14"/>`
    + `<ellipse cx="48" cy="43" rx="17" ry="20" fill="${skin}"/>${beard}${top}<g fill="#26262b"><circle cx="41" cy="43" r="1.9"/><circle cx="55" cy="43" r="1.9"/></g>`
    + `<path d="M42 52q6 5 12 0" fill="none" stroke="#26262b" stroke-width="1.8" stroke-linecap="round"/>${glasses}</svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

/** The cities of the demo in the shape of `createPeopleMap`. */
export function makeCities(seed = 7) {
  const random = mulberry32(seed);
  const shuffled = (from) => from.map((value) => [random(), value]).sort((a, b) => a[0] - b[0]).map(([, value]) => value);
  return CITIES.map(([name, lat, lon, size, names]) => {
    const [firsts, lasts, light, dark] = NAMES[names];
    const skins = SKIN.slice(light, dark + 1);
    const first = shuffled(firsts), last = shuffled(lasts), says = shuffled(SAYS), does = shuffled(DOES);
    const people = Array.from({ length: size }, (_, i) => {
      const called = first[i % first.length];
      return {
        id: `${name}-${i}`,
        name: `${called} ${last[(i + Math.floor(i / first.length)) % last.length]}`,
        about: does[i % does.length],
        says: i === 0 || random() < 0.42 ? says[i % says.length] : undefined,
        photo: random() < 0.8 ? drawFace(random, skins, BEARDS.has(called)) : undefined, // the others show their initials
      };
    });
    return { name, lat, lon, people };
  });
}
