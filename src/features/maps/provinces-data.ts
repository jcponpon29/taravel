import type { IslandGroup, Trip, VisitedProvince } from '@/types/database';

export interface PhilippineProvince {
  code: string;
  name: string;
  region: string;
  islandGroup: Exclude<IslandGroup, 'international'>;
  capital: string;
  lat: number;
  lng: number;
  /** Stylized radius on the archipelago map canvas (relative weight by land area) */
  mapRadius: number;
  emoji: string;
  highlight: string;
  aliases: readonly string[];
}

export interface ProvincePassportStats {
  totalProvinces: number;
  visitedCount: number;
  wishlistCount: number;
  percentage: number;
  byIslandGroup: Record<
    Exclude<IslandGroup, 'international'>,
    { total: number; visited: number; wishlist: number; percentage: number }
  >;
}

export interface TravelerRank {
  title: string;
  emoji: string;
  nextMilestone: number | null;
  tagline: string;
}

/**
 * Complete catalog of all 82 Philippine Provinces + Metro Manila (NCR) = 83 trackable areas,
 * modeled after Mayi Travel Buddy's signature Philippines visited-provinces passport map.
 * Uses accurate WGS-84 coordinates so both the interactive SVG archipelago map and Mapbox
 * GeoJSON overlays stay perfectly aligned.
 */
export const PHILIPPINE_PROVINCES: readonly PhilippineProvince[] = [
  // ── LUZON (38 Provinces + Metro Manila NCR = 39) ──────────────────────────
  {
    code: 'PH-NCR',
    name: 'Metro Manila',
    region: 'NCR',
    islandGroup: 'luzon',
    capital: 'Manila',
    lat: 14.5995,
    lng: 120.9842,
    mapRadius: 7.5,
    emoji: '🏙️',
    highlight: 'Intramuros, BGC, Makati & Binondo food crawl',
    aliases: ['manila', 'ncr', 'makati', 'bgc', 'taguig', 'quezon city', 'pasig', 'pasay', 'mandaluyong', 'paranaque', 'alabang', 'muntinlupa', 'marikina', 'caloocan', 'san juan', 'las pinas'],
  },
  {
    code: 'PH-BTN',
    name: 'Batanes',
    region: 'Cagayan Valley',
    islandGroup: 'luzon',
    capital: 'Basco',
    lat: 20.4485,
    lng: 121.9708,
    mapRadius: 5.5,
    emoji: '🌬️',
    highlight: 'Marlboro Hills, Basco Lighthouse & stone houses',
    aliases: ['basco', 'sabtang', 'itbayat'],
  },
  {
    code: 'PH-ILN',
    name: 'Ilocos Norte',
    region: 'Ilocos Region',
    islandGroup: 'luzon',
    capital: 'Laoag',
    lat: 18.1647,
    lng: 120.7116,
    mapRadius: 7.5,
    emoji: '💨',
    highlight: 'Bangui Windmills, Paoay Church & Pagudpud',
    aliases: ['laoag', 'paoay', 'pagudpud', 'bangui', 'batac'],
  },
  {
    code: 'PH-ILS',
    name: 'Ilocos Sur',
    region: 'Ilocos Region',
    islandGroup: 'luzon',
    capital: 'Vigan',
    lat: 17.2279,
    lng: 120.574,
    mapRadius: 6.5,
    emoji: '🏛️',
    highlight: 'Calle Crisologo heritage cobblestones & empanada',
    aliases: ['vigan', 'candon', 'calle crisologo'],
  },
  {
    code: 'PH-LUN',
    name: 'La Union',
    region: 'Ilocos Region',
    islandGroup: 'luzon',
    capital: 'San Fernando',
    lat: 16.6159,
    lng: 120.3209,
    mapRadius: 6,
    emoji: '🏄',
    highlight: 'San Juan surf breaks, sunset cafés & Tangadan Falls',
    aliases: ['elyu', 'san juan la union', 'urbiztondo', 'bauang'],
  },
  {
    code: 'PH-PAN',
    name: 'Pangasinan',
    region: 'Ilocos Region',
    islandGroup: 'luzon',
    capital: 'Lingayen',
    lat: 15.8949,
    lng: 120.2863,
    mapRadius: 8.5,
    emoji: '🏝️',
    highlight: 'Hundred Islands National Park & Bolinao lighthouse',
    aliases: ['alaminos', 'hundred islands', 'bolinao', 'dagupan', 'lingayen', 'patar'],
  },
  {
    code: 'PH-ABR',
    name: 'Abra',
    region: 'CAR',
    islandGroup: 'luzon',
    capital: 'Bangued',
    lat: 17.5951,
    lng: 120.7983,
    mapRadius: 7,
    emoji: '🏞️',
    highlight: 'Kaparkan terraced waterfalls & highland valleys',
    aliases: ['bangued', 'kaparkan'],
  },
  {
    code: 'PH-APA',
    name: 'Apayao',
    region: 'CAR',
    islandGroup: 'luzon',
    capital: 'Kabugao',
    lat: 18.012,
    lng: 121.171,
    mapRadius: 7,
    emoji: '🌿',
    highlight: 'Lussok Crystal Cave & pristine river gorges',
    aliases: ['kabugao', 'luna apayao'],
  },
  {
    code: 'PH-BEN',
    name: 'Benguet',
    region: 'CAR',
    islandGroup: 'luzon',
    capital: 'La Trinidad',
    lat: 16.4023,
    lng: 120.596,
    mapRadius: 6.8,
    emoji: '🏔️',
    highlight: 'Baguio pine ridges, Atok flower farms & Mt. Pulag',
    aliases: ['baguio', 'baguio city', 'la trinidad', 'atok', 'mt pulag', 'itogon'],
  },
  {
    code: 'PH-IFU',
    name: 'Ifugao',
    region: 'CAR',
    islandGroup: 'luzon',
    capital: 'Lagawe',
    lat: 16.8331,
    lng: 121.171,
    mapRadius: 6.5,
    emoji: '🌾',
    highlight: 'Banaue & Batad UNESCO Rice Terraces',
    aliases: ['banaue', 'batad', 'lagawe', 'kiangan', 'rice terraces'],
  },
  {
    code: 'PH-KAL',
    name: 'Kalinga',
    region: 'CAR',
    islandGroup: 'luzon',
    capital: 'Tabuk',
    lat: 17.474,
    lng: 121.3542,
    mapRadius: 6.5,
    emoji: '⛰️',
    highlight: 'Buscalan mountain village & Chico River rafting',
    aliases: ['buscalan', 'tinglayan', 'tabuk', 'chico river'],
  },
  {
    code: 'PH-MOU',
    name: 'Mountain Province',
    region: 'CAR',
    islandGroup: 'luzon',
    capital: 'Bontoc',
    lat: 17.0663,
    lng: 121.0335,
    mapRadius: 6.2,
    emoji: '☁️',
    highlight: 'Sagada hanging coffins, sea of clouds & caves',
    aliases: ['sagada', 'bontoc', 'kiltepan', 'sumaguing'],
  },
  {
    code: 'PH-CAG',
    name: 'Cagayan',
    region: 'Cagayan Valley',
    islandGroup: 'luzon',
    capital: 'Tuguegarao',
    lat: 18.249,
    lng: 121.8788,
    mapRadius: 9,
    emoji: '🌅',
    highlight: 'Palaui Island, Callao Cave & Anguib Beach',
    aliases: ['tuguegarao', 'palaui', 'santa ana cagayan', 'callao cave', 'aparri'],
  },
  {
    code: 'PH-ISA',
    name: 'Isabela',
    region: 'Cagayan Valley',
    islandGroup: 'luzon',
    capital: 'Ilagan',
    lat: 16.9754,
    lng: 121.8107,
    mapRadius: 9.5,
    emoji: '🌄',
    highlight: 'Magat Dam, Sierra Madre coast & pancit cabagan',
    aliases: ['ilagan', 'cauayan', 'santiago isabela', 'palanan'],
  },
  {
    code: 'PH-NUV',
    name: 'Nueva Vizcaya',
    region: 'Cagayan Valley',
    islandGroup: 'luzon',
    capital: 'Bayombong',
    lat: 16.3301,
    lng: 121.171,
    mapRadius: 7,
    emoji: '🍊',
    highlight: 'Capisaan Cave & Dalton Pass mountain drives',
    aliases: ['bayombong', 'solano', 'santa fe nueva vizcaya'],
  },
  {
    code: 'PH-QUI',
    name: 'Quirino',
    region: 'Cagayan Valley',
    islandGroup: 'luzon',
    capital: 'Cabarroguis',
    lat: 16.27,
    lng: 121.537,
    mapRadius: 6.2,
    emoji: '🚣',
    highlight: 'Governor Rapids limestone gorge & waterfalls',
    aliases: ['cabarroguis', 'maddela', 'governor rapids'],
  },
  {
    code: 'PH-AUR',
    name: 'Aurora',
    region: 'Central Luzon',
    islandGroup: 'luzon',
    capital: 'Baler',
    lat: 15.7585,
    lng: 121.5608,
    mapRadius: 7.2,
    emoji: '🌊',
    highlight: 'Baler Sabang surf beach, Dingalan & Mother Falls',
    aliases: ['baler', 'dingalan', 'sabang baler', 'casiguran'],
  },
  {
    code: 'PH-BAN',
    name: 'Bataan',
    region: 'Central Luzon',
    islandGroup: 'luzon',
    capital: 'Balanga',
    lat: 14.6417,
    lng: 120.4818,
    mapRadius: 6,
    emoji: '🏰',
    highlight: 'Las Casas Filipinas de Acuzar & Mt. Samat',
    aliases: ['balanga', 'bagac', 'morong', 'las casas', 'mariveles'],
  },
  {
    code: 'PH-BUL',
    name: 'Bulacan',
    region: 'Central Luzon',
    islandGroup: 'luzon',
    capital: 'Malolos',
    lat: 14.9963,
    lng: 121.0558,
    mapRadius: 6.8,
    emoji: '⛪',
    highlight: 'Barasoain Church, Biak-na-Bato & Verdivia Falls',
    aliases: ['malolos', 'meycauayan', 'san jose del monte', 'sjdm', 'dona remedios trinidad', 'drt'],
  },
  {
    code: 'PH-NUE',
    name: 'Nueva Ecija',
    region: 'Central Luzon',
    islandGroup: 'luzon',
    capital: 'Palayan',
    lat: 15.5784,
    lng: 121.1113,
    mapRadius: 8.2,
    emoji: '🌾',
    highlight: 'Minalungao National Park & Pantabangan Lake',
    aliases: ['cabanatuan', 'minalungao', 'pantabangan', 'palayan'],
  },
  {
    code: 'PH-PAM',
    name: 'Pampanga',
    region: 'Central Luzon',
    islandGroup: 'luzon',
    capital: 'San Fernando',
    lat: 15.0794,
    lng: 120.62,
    mapRadius: 6.6,
    emoji: '🍲',
    highlight: 'Culinary capital, Clark & Mt. Pinatubo crater trek',
    aliases: ['angeles', 'clark', 'san fernando pampanga', 'pinatubo', 'porac'],
  },
  {
    code: 'PH-TAR',
    name: 'Tarlac',
    region: 'Central Luzon',
    islandGroup: 'luzon',
    capital: 'Tarlac City',
    lat: 15.4755,
    lng: 120.5963,
    mapRadius: 6.8,
    emoji: '🌋',
    highlight: 'Capas jump-off to Mt. Pinatubo & Monasterio de Tarlac',
    aliases: ['tarlac city', 'capas', 'monasterio de tarlac'],
  },
  {
    code: 'PH-ZMB',
    name: 'Zambales',
    region: 'Central Luzon',
    islandGroup: 'luzon',
    capital: 'Iba',
    lat: 15.3269,
    lng: 120.0683,
    mapRadius: 7.5,
    emoji: '⛺',
    highlight: 'Anawangin Cove, Liwliwa surf & Subic Bay',
    aliases: ['subic', 'olongapo', 'san antonio zambales', 'anawangin', 'liwliwa', 'san felipe', 'iba', 'potipot'],
  },
  {
    code: 'PH-BTG',
    name: 'Batangas',
    region: 'CALABARZON',
    islandGroup: 'luzon',
    capital: 'Batangas City',
    lat: 13.7565,
    lng: 121.0583,
    mapRadius: 7.2,
    emoji: '🤿',
    highlight: 'Anilao diving, Laiya, Nasugbu & Taal Heritage Town',
    aliases: ['batangas city', 'anilao', 'nasugbu', 'laiya', 'calatagan', 'taal', 'lipa', 'tingloy', 'masasa'],
  },
  {
    code: 'PH-CAV',
    name: 'Cavite',
    region: 'CALABARZON',
    islandGroup: 'luzon',
    capital: 'Trece Martires',
    lat: 14.2456,
    lng: 120.8786,
    mapRadius: 6,
    emoji: '☕',
    highlight: 'Tagaytay ridge cafés, Taal Volcano views & Corregidor',
    aliases: ['tagaytay', 'bacoor', 'imus', 'dasmarinas', 'silang', 'alfonso', 'kawit'],
  },
  {
    code: 'PH-LAG',
    name: 'Laguna',
    region: 'CALABARZON',
    islandGroup: 'luzon',
    capital: 'Santa Cruz',
    lat: 14.1647,
    lng: 121.4158,
    mapRadius: 6.5,
    emoji: '💦',
    highlight: 'Pagsanjan Falls, Los Baños hot springs & Lake Pandin',
    aliases: ['calamba', 'santa rosa', 'nuvali', 'los banos', 'pagsanjan', 'san pablo', 'paete', 'liliw', 'binan', 'san pedro'],
  },
  {
    code: 'PH-QUE',
    name: 'Quezon',
    region: 'CALABARZON',
    islandGroup: 'luzon',
    capital: 'Lucena',
    lat: 14.029,
    lng: 122.0273,
    mapRadius: 8.5,
    emoji: '🌴',
    highlight: 'Cagbalete Island, Jomalig golden sands & Kamay ni Hesus',
    aliases: ['lucena', 'lucban', 'jomalig', 'cagbalete', 'real quezon', 'tayabas', 'sariaya'],
  },
  {
    code: 'PH-RIZ',
    name: 'Rizal',
    region: 'CALABARZON',
    islandGroup: 'luzon',
    capital: 'Antipolo',
    lat: 14.6037,
    lng: 121.3084,
    mapRadius: 6,
    emoji: '🎨',
    highlight: 'Pinto Art Museum, Tanay sea of clouds & Masungi Georeserve',
    aliases: ['antipolo', 'tanay', 'masungi', 'cainta', 'taytay', 'angono', 'daraitan'],
  },
  {
    code: 'PH-MAD',
    name: 'Marinduque',
    region: 'MIMAROPA',
    islandGroup: 'luzon',
    capital: 'Boac',
    lat: 13.4767,
    lng: 121.9032,
    mapRadius: 5.5,
    emoji: '🎭',
    highlight: 'Maniwaya Island sandbar & Moriones heritage',
    aliases: ['boac', 'maniwaya', 'poctoy'],
  },
  {
    code: 'PH-MDC',
    name: 'Occidental Mindoro',
    region: 'MIMAROPA',
    islandGroup: 'luzon',
    capital: 'Mamburao',
    lat: 13.1024,
    lng: 120.7651,
    mapRadius: 7.5,
    emoji: '🐢',
    highlight: 'Apo Reef Natural Park & Pandan Island diving',
    aliases: ['apo reef', 'sablayan', 'san jose mindoro', 'mamburao'],
  },
  {
    code: 'PH-MDR',
    name: 'Oriental Mindoro',
    region: 'MIMAROPA',
    islandGroup: 'luzon',
    capital: 'Calapan',
    lat: 13.0565,
    lng: 121.4069,
    mapRadius: 7.2,
    emoji: '🏖️',
    highlight: 'Puerto Galera White Beach & Verde Island Passage',
    aliases: ['puerto galera', 'calapan', 'sabang mindoro', 'white beach mindoro'],
  },
  {
    code: 'PH-PLW',
    name: 'Palawan',
    region: 'MIMAROPA',
    islandGroup: 'luzon',
    capital: 'Puerto Princesa',
    lat: 9.8349,
    lng: 118.7384,
    mapRadius: 10,
    emoji: '🏝️',
    highlight: 'El Nido lagoons, Coron shipwrecks, Port Barton & Balabac',
    aliases: ['el nido', 'coron', 'puerto princesa', 'port barton', 'san vicente', 'balabac', 'busuanga', 'taytay palawan'],
  },
  {
    code: 'PH-ROM',
    name: 'Romblon',
    region: 'MIMAROPA',
    islandGroup: 'luzon',
    capital: 'Romblon',
    lat: 12.5778,
    lng: 122.2691,
    mapRadius: 5.8,
    emoji: '💎',
    highlight: 'Cresta de Gallo sandbar, Bonbon Beach & Sibuyan',
    aliases: ['sibuyan', 'tablas', 'cresta de gallo', 'bonbon beach'],
  },
  {
    code: 'PH-ALB',
    name: 'Albay',
    region: 'Bicol Region',
    islandGroup: 'luzon',
    capital: 'Legazpi',
    lat: 13.1775,
    lng: 123.528,
    mapRadius: 6.8,
    emoji: '🌋',
    highlight: 'Mayon Volcano perfect cone, Cagsawa Ruins & sili ice cream',
    aliases: ['legazpi', 'mayon', 'daraga', 'cagsawa', 'tabaco'],
  },
  {
    code: 'PH-CAN',
    name: 'Camarines Norte',
    region: 'Bicol Region',
    islandGroup: 'luzon',
    capital: 'Daet',
    lat: 14.139,
    lng: 122.7633,
    mapRadius: 6.4,
    emoji: '🏕️',
    highlight: 'Calaguas Mahabang Buhangin & Bagasbas surf',
    aliases: ['calaguas', 'daet', 'bagasbas', 'vinzons'],
  },
  {
    code: 'PH-CAS',
    name: 'Camarines Sur',
    region: 'Bicol Region',
    islandGroup: 'luzon',
    capital: 'Pili',
    lat: 13.525,
    lng: 123.3486,
    mapRadius: 8,
    emoji: '🚤',
    highlight: 'Caramoan limestone islands, CWC wakeboarding & Naga',
    aliases: ['naga', 'caramoan', 'pili', 'camsur', 'mt isarog'],
  },
  {
    code: 'PH-CAT',
    name: 'Catanduanes',
    region: 'Bicol Region',
    islandGroup: 'luzon',
    capital: 'Virac',
    lat: 13.7089,
    lng: 124.2422,
    mapRadius: 6,
    emoji: '🌿',
    highlight: 'Binurong Point cliffs, Puraran surf & Maribina Falls',
    aliases: ['virac', 'binurong', 'puraran', 'baras'],
  },
  {
    code: 'PH-MAS',
    name: 'Masbate',
    region: 'Bicol Region',
    islandGroup: 'luzon',
    capital: 'Masbate City',
    lat: 12.3694,
    lng: 123.6249,
    mapRadius: 7,
    emoji: '🤠',
    highlight: 'Burias Island rock formations & Rodeo capital',
    aliases: ['burias', 'masbate city', 'ticao', 'animasola'],
  },
  {
    code: 'PH-SOR',
    name: 'Sorsogon',
    region: 'Bicol Region',
    islandGroup: 'luzon',
    capital: 'Sorsogon City',
    lat: 12.8333,
    lng: 124.0,
    mapRadius: 6.4,
    emoji: '🐋',
    highlight: 'Donsol whale sharks, Subic pink beach & Bulusan Lake',
    aliases: ['donsol', 'matnog', 'bulusan', 'gubat', 'sorsogon city'],
  },

  // ── VISAYAS (16 Provinces) ────────────────────────────────────────────────
  {
    code: 'PH-AKL',
    name: 'Aklan',
    region: 'Western Visayas',
    islandGroup: 'visayas',
    capital: 'Kalibo',
    lat: 11.8166,
    lng: 122.0942,
    mapRadius: 6.6,
    emoji: '🌅',
    highlight: 'Boracay White Beach, Hinugtan & Ati-Atihan festival',
    aliases: ['boracay', 'caticlan', 'malay', 'kalibo', 'station 1', 'station 2'],
  },
  {
    code: 'PH-ANT',
    name: 'Antique',
    region: 'Western Visayas',
    islandGroup: 'visayas',
    capital: 'San Jose de Buenavista',
    lat: 11.3806,
    lng: 122.0635,
    mapRadius: 6.8,
    emoji: '🛁',
    highlight: 'Tibiao kawa hot bath, Mararison Island & Seco sandbar',
    aliases: ['tibiao', 'mararison', 'culasi', 'seco island'],
  },
  {
    code: 'PH-CAP',
    name: 'Capiz',
    region: 'Western Visayas',
    islandGroup: 'visayas',
    capital: 'Roxas City',
    lat: 11.3889,
    lng: 122.6277,
    mapRadius: 6.5,
    emoji: '🦀',
    highlight: 'Seafood capital of the Philippines & Baybay Beach',
    aliases: ['roxas city', 'panay church', 'mantalinga'],
  },
  {
    code: 'PH-GUI',
    name: 'Guimaras',
    region: 'Western Visayas',
    islandGroup: 'visayas',
    capital: 'Jordan',
    lat: 10.5929,
    lng: 122.6325,
    mapRadius: 5.2,
    emoji: '🥭',
    highlight: 'Sweetest mangoes, Guisi Lighthouse & Taklong Island',
    aliases: ['jordan guimaras', 'guisi', 'alubihod'],
  },
  {
    code: 'PH-ILI',
    name: 'Iloilo',
    region: 'Western Visayas',
    islandGroup: 'visayas',
    capital: 'Iloilo City',
    lat: 10.7202,
    lng: 122.5621,
    mapRadius: 7.8,
    emoji: '🍜',
    highlight: 'Islas de Gigantes, Miag-ao Church & La Paz batchoy',
    aliases: ['iloilo city', 'gigantes', 'carles', 'miagao', 'jaro'],
  },
  {
    code: 'PH-NEC',
    name: 'Negros Occidental',
    region: 'Negros Island Region',
    islandGroup: 'visayas',
    capital: 'Bacolod',
    lat: 10.4706,
    lng: 122.9765,
    mapRadius: 8.2,
    emoji: '🍗',
    highlight: 'The Ruins, Lakawon Island, Bacolod inasal & Sipalay',
    aliases: ['bacolod', 'silay', 'talisay negros', 'sipalay', 'lakawon', 'campuestohan'],
  },
  {
    code: 'PH-NER',
    name: 'Negros Oriental',
    region: 'Negros Island Region',
    islandGroup: 'visayas',
    capital: 'Dumaguete',
    lat: 9.6282,
    lng: 123.025,
    mapRadius: 7.5,
    emoji: '🐢',
    highlight: 'Apo Island sea turtles, Dumaguete & Manjuyod Sandbar',
    aliases: ['dumaguete', 'apo island', 'dauin', 'bais', 'manjuyod', 'valencia negros'],
  },
  {
    code: 'PH-BOH',
    name: 'Bohol',
    region: 'Central Visayas',
    islandGroup: 'visayas',
    capital: 'Tagbilaran',
    lat: 9.85,
    lng: 124.1435,
    mapRadius: 7.5,
    emoji: '⛰️',
    highlight: 'Chocolate Hills, Panglao Alona Beach & Tarsier sanctuary',
    aliases: ['panglao', 'tagbilaran', 'alona beach', 'chocolate hills', 'loboc', 'anda bohol', 'balicasag'],
  },
  {
    code: 'PH-CEB',
    name: 'Cebu',
    region: 'Central Visayas',
    islandGroup: 'visayas',
    capital: 'Cebu City',
    lat: 10.3157,
    lng: 123.8854,
    mapRadius: 8.5,
    emoji: '🐠',
    highlight: 'Moalboal sardine run, Kawasan Falls, Bantayan & Malapascua',
    aliases: ['cebu city', 'mactan', 'lapu-lapu', 'moalboal', 'oslob', 'bantayan', 'malapascua', 'kawasan', 'badian', 'camotes', 'mandaue'],
  },
  {
    code: 'PH-SIG',
    name: 'Siquijor',
    region: 'Central Visayas',
    islandGroup: 'visayas',
    capital: 'Siquijor',
    lat: 9.1999,
    lng: 123.5952,
    mapRadius: 5.5,
    emoji: '✨',
    highlight: 'Cambugahay Falls, Salagdoong cliff jump & Paliton sunset',
    aliases: ['san juan siquijor', 'paliton', 'cambugahay', 'lazi'],
  },
  {
    code: 'PH-BIL',
    name: 'Biliran',
    region: 'Eastern Visayas',
    islandGroup: 'visayas',
    capital: 'Naval',
    lat: 11.5833,
    lng: 124.4642,
    mapRadius: 5.2,
    emoji: '🏝️',
    highlight: 'Sambawan Island ridge & Tinago Falls',
    aliases: ['naval', 'sambawan', 'maripipi'],
  },
  {
    code: 'PH-EAS',
    name: 'Eastern Samar',
    region: 'Eastern Visayas',
    islandGroup: 'visayas',
    capital: 'Borongan',
    lat: 11.5086,
    lng: 125.499,
    mapRadius: 7.4,
    emoji: '🏄',
    highlight: 'Calicoan Island surf breaks & Sulangan',
    aliases: ['borongan', 'guiuan', 'calicoan'],
  },
  {
    code: 'PH-LEY',
    name: 'Leyte',
    region: 'Eastern Visayas',
    islandGroup: 'visayas',
    capital: 'Tacloban',
    lat: 11.005,
    lng: 124.85,
    mapRadius: 8,
    emoji: '🌉',
    highlight: 'Kalanggaman Island sandbar & San Juanico Bridge',
    aliases: ['tacloban', 'ormoc', 'kalanggaman', 'palompon', 'baybay'],
  },
  {
    code: 'PH-NSA',
    name: 'Northern Samar',
    region: 'Eastern Visayas',
    islandGroup: 'visayas',
    capital: 'Catarman',
    lat: 12.3614,
    lng: 124.7741,
    mapRadius: 7,
    emoji: '🪨',
    highlight: 'Biri Island towering rock formations & Capul',
    aliases: ['biri', 'catarman', 'allen samar', 'capul'],
  },
  {
    code: 'PH-WSA',
    name: 'Samar',
    region: 'Eastern Visayas',
    islandGroup: 'visayas',
    capital: 'Catbalogan',
    lat: 11.8602,
    lng: 125.0388,
    mapRadius: 7.8,
    emoji: '🕳️',
    highlight: 'Sohoton Natural Bridge, Ulot River & Langun-Gobingob Cave',
    aliases: ['catbalogan', 'calbayog', 'basey', 'sohoton samar'],
  },
  {
    code: 'PH-SLE',
    name: 'Southern Leyte',
    region: 'Eastern Visayas',
    islandGroup: 'visayas',
    capital: 'Maasin',
    lat: 10.2784,
    lng: 125.0412,
    mapRadius: 6.4,
    emoji: '🤿',
    highlight: 'Limasawa Island & Padre Burgos whale shark diving',
    aliases: ['maasin', 'limasawa', 'padre burgos', 'pintuyan'],
  },

  // ── MINDANAO (28 Provinces) ───────────────────────────────────────────────
  {
    code: 'PH-ZAN',
    name: 'Zamboanga del Norte',
    region: 'Zamboanga Peninsula',
    islandGroup: 'mindanao',
    capital: 'Dipolog',
    lat: 8.3886,
    lng: 123.1689,
    mapRadius: 7.8,
    emoji: '🌅',
    highlight: 'Dakak Beach, Dapitan Rizal Shrine & Dipolog sunset',
    aliases: ['dipolog', 'dapitan', 'dakak'],
  },
  {
    code: 'PH-ZAS',
    name: 'Zamboanga del Sur',
    region: 'Zamboanga Peninsula',
    islandGroup: 'mindanao',
    capital: 'Pagadian',
    lat: 7.8383,
    lng: 123.2967,
    mapRadius: 7.6,
    emoji: '🌸',
    highlight: 'Santa Cruz Pink Sand Island & Zamboanga vinta sails',
    aliases: ['zamboanga', 'zamboanga city', 'pagadian', 'santa cruz island', 'once islas'],
  },
  {
    code: 'PH-ZSI',
    name: 'Zamboanga Sibugay',
    region: 'Zamboanga Peninsula',
    islandGroup: 'mindanao',
    capital: 'Ipil',
    lat: 7.7983,
    lng: 122.625,
    mapRadius: 6.8,
    emoji: '🐚',
    highlight: 'Buluan Island Marine Sanctuary & hidden bays',
    aliases: ['ipil', 'buluan island'],
  },
  {
    code: 'PH-BUK',
    name: 'Bukidnon',
    region: 'Northern Mindanao',
    islandGroup: 'mindanao',
    capital: 'Malaybalay',
    lat: 8.0515,
    lng: 125.0928,
    mapRadius: 9,
    emoji: '🌲',
    highlight: 'Dahilayan Adventure Park, Communal Ranch & Mt. Kitanglad',
    aliases: ['dahilayan', 'impasugong', 'malaybalay', 'valencia bukidnon', 'manolo fortich', 'communal ranch'],
  },
  {
    code: 'PH-CAM',
    name: 'Camiguin',
    region: 'Northern Mindanao',
    islandGroup: 'mindanao',
    capital: 'Mambajao',
    lat: 9.1732,
    lng: 124.7299,
    mapRadius: 5.5,
    emoji: '🌋',
    highlight: 'White Island sandbar, Sunken Cemetery & Hibok-Hibok',
    aliases: ['mambajao', 'white island camiguin', 'sunken cemetery', 'mantigue'],
  },
  {
    code: 'PH-LAN',
    name: 'Lanao del Norte',
    region: 'Northern Mindanao',
    islandGroup: 'mindanao',
    capital: 'Tubod',
    lat: 8.0596,
    lng: 124.0046,
    mapRadius: 7,
    emoji: '💧',
    highlight: 'Iligan City of Waterfalls — Maria Cristina & Tinago Falls',
    aliases: ['iligan', 'tinago falls', 'maria cristina', 'tubod'],
  },
  {
    code: 'PH-MSC',
    name: 'Misamis Occidental',
    region: 'Northern Mindanao',
    islandGroup: 'mindanao',
    capital: 'Oroquieta',
    lat: 8.3375,
    lng: 123.7071,
    mapRadius: 6.5,
    emoji: '🐬',
    highlight: 'Ozamiz heritage fort & Baliangao coastal sanctuary',
    aliases: ['ozamiz', 'oroquieta', 'tangub'],
  },
  {
    code: 'PH-MSR',
    name: 'Misamis Oriental',
    region: 'Northern Mindanao',
    islandGroup: 'mindanao',
    capital: 'Cagayan de Oro',
    lat: 8.5046,
    lng: 124.622,
    mapRadius: 7.4,
    emoji: '🛶',
    highlight: 'Cagayan de Oro whitewater rafting & Claveria ridges',
    aliases: ['cagayan de oro', 'cdo', 'claveria', 'initao', 'gingoog'],
  },
  {
    code: 'PH-COM',
    name: 'Davao de Oro',
    region: 'Davao Region',
    islandGroup: 'mindanao',
    capital: 'Nabunturan',
    lat: 7.6054,
    lng: 126.0893,
    mapRadius: 7.2,
    emoji: '⛰️',
    highlight: 'Awao Falls, Lake Leonard & highland sea of clouds',
    aliases: ['nabunturan', 'compostela valley', 'maragusan', 'new bataan'],
  },
  {
    code: 'PH-DAV',
    name: 'Davao del Norte',
    region: 'Davao Region',
    islandGroup: 'mindanao',
    capital: 'Tagum',
    lat: 7.5618,
    lng: 125.6533,
    mapRadius: 7.2,
    emoji: '🏝️',
    highlight: 'Samal Island turquoise coves & Tagum palm avenues',
    aliases: ['samal', 'samal island', 'tagum', 'igacos', 'panabo', 'talikud'],
  },
  {
    code: 'PH-DAS',
    name: 'Davao del Sur',
    region: 'Davao Region',
    islandGroup: 'mindanao',
    capital: 'Digos',
    lat: 6.7663,
    lng: 125.3284,
    mapRadius: 7.8,
    emoji: '🦅',
    highlight: 'Davao City, Mt. Apo summit, Philippine Eagle Center & Eden',
    aliases: ['davao', 'davao city', 'digos', 'mt apo', 'santa cruz davao', 'buda'],
  },
  {
    code: 'PH-DVO',
    name: 'Davao Occidental',
    region: 'Davao Region',
    islandGroup: 'mindanao',
    capital: 'Malita',
    lat: 6.1353,
    lng: 125.6126,
    mapRadius: 6.5,
    emoji: '🏝️',
    highlight: 'Balut & Sarangani volcanic islands & untouched reefs',
    aliases: ['malita', 'balut island', 'jose abad santos'],
  },
  {
    code: 'PH-DAO',
    name: 'Davao Oriental',
    region: 'Davao Region',
    islandGroup: 'mindanao',
    capital: 'Mati',
    lat: 7.1211,
    lng: 126.3519,
    mapRadius: 8,
    emoji: '🏄',
    highlight: 'Mati Dahican Beach, Sleeping Dinosaur & Mt. Hamiguitan',
    aliases: ['mati', 'dahican', 'pujada', 'governor generoso', 'aliwagwag'],
  },
  {
    code: 'PH-NCO',
    name: 'Cotabato',
    region: 'SOCCSKSARGEN',
    islandGroup: 'mindanao',
    capital: 'Kidapawan',
    lat: 7.1965,
    lng: 124.855,
    mapRadius: 8.4,
    emoji: '💧',
    highlight: 'Asik-Asik curtain waterfalls & Kidapawan trails',
    aliases: ['kidapawan', 'north cotabato', 'asik-asik', 'alamada'],
  },
  {
    code: 'PH-SAR',
    name: 'Sarangani',
    region: 'SOCCSKSARGEN',
    islandGroup: 'mindanao',
    capital: 'Alabel',
    lat: 5.9267,
    lng: 125.193,
    mapRadius: 7,
    emoji: '🏖️',
    highlight: 'Glan Gumasa White Beach & Maitum water tubing',
    aliases: ['glan', 'gumasa', 'alabel', 'maitum', 'kiamba'],
  },
  {
    code: 'PH-SCO',
    name: 'South Cotabato',
    region: 'SOCCSKSARGEN',
    islandGroup: 'mindanao',
    capital: 'Koronadal',
    lat: 6.3358,
    lng: 124.7741,
    mapRadius: 7.8,
    emoji: '🏞️',
    highlight: 'Lake Sebu Seven Falls, General Santos tuna & Mt. Matutum',
    aliases: ['general santos', 'gensan', 'lake sebu', 'koronadal', 'polomolok', 'holon'],
  },
  {
    code: 'PH-SUK',
    name: 'Sultan Kudarat',
    region: 'SOCCSKSARGEN',
    islandGroup: 'mindanao',
    capital: 'Isulan',
    lat: 6.5069,
    lng: 124.4198,
    mapRadius: 7.6,
    emoji: '🌅',
    highlight: 'La Palmera Mountain Ridge & Baras Bird Sanctuary',
    aliases: ['isulan', 'tacurong', 'kalamansig', 'la palmera'],
  },
  {
    code: 'PH-AGN',
    name: 'Agusan del Norte',
    region: 'Caraga',
    islandGroup: 'mindanao',
    capital: 'Cabadbaran',
    lat: 8.9456,
    lng: 125.5319,
    mapRadius: 7,
    emoji: '🏛️',
    highlight: 'Butuan Balangay heritage & Vinapor Jurassic cliffs',
    aliases: ['butuan', 'cabadbaran', 'carmen agusan', 'buenavista agusan'],
  },
  {
    code: 'PH-AGS',
    name: 'Agusan del Sur',
    region: 'Caraga',
    islandGroup: 'mindanao',
    capital: 'Prosperidad',
    lat: 8.4046,
    lng: 125.8295,
    mapRadius: 8.6,
    emoji: '🌿',
    highlight: 'Agusan Marsh Wildlife Sanctuary & Tugonan Falls',
    aliases: ['prosperidad', 'san francisco agusan', 'agusan marsh', 'bayugan'],
  },
  {
    code: 'PH-DIN',
    name: 'Dinagat Islands',
    region: 'Caraga',
    islandGroup: 'mindanao',
    capital: 'San Jose',
    lat: 10.1282,
    lng: 125.6095,
    mapRadius: 5.5,
    emoji: '🏝️',
    highlight: 'Bitaog Beach, Lake Bababu & Blue Lagoon',
    aliases: ['dinagat', 'bitaog', 'bababu'],
  },
  {
    code: 'PH-SUN',
    name: 'Surigao del Norte',
    region: 'Caraga',
    islandGroup: 'mindanao',
    capital: 'Surigao City',
    lat: 9.789,
    lng: 126.05,
    mapRadius: 7.2,
    emoji: '🌊',
    highlight: 'Siargao Cloud 9, Sugba Lagoon, Sohoton Cove & Bucas Grande',
    aliases: ['siargao', 'general luna', 'cloud 9', 'surigao', 'surigao city', 'bucas grande', 'sohoton cove', 'del carmen', 'pacifico'],
  },
  {
    code: 'PH-SUR',
    name: 'Surigao del Sur',
    region: 'Caraga',
    islandGroup: 'mindanao',
    capital: 'Tandag',
    lat: 8.5405,
    lng: 126.1145,
    mapRadius: 7.8,
    emoji: '💙',
    highlight: 'Hinatuan Enchanted River, Tinuy-an Falls & Britania Islands',
    aliases: ['hinatuan', 'enchanted river', 'bislig', 'tinuy-an', 'britania', 'tandag', 'lanuza'],
  },
  {
    code: 'PH-BAS',
    name: 'Basilan',
    region: 'BARMM',
    islandGroup: 'mindanao',
    capital: 'Lamitan',
    lat: 6.578,
    lng: 122.025,
    mapRadius: 5.8,
    emoji: '🏖️',
    highlight: 'Malamawi White Beach & Yakan weaving heritage',
    aliases: ['isabela city', 'malamawi', 'lamitan'],
  },
  {
    code: 'PH-LAS',
    name: 'Lanao del Sur',
    region: 'BARMM',
    islandGroup: 'mindanao',
    capital: 'Marawi',
    lat: 7.8232,
    lng: 124.4198,
    mapRadius: 7.6,
    emoji: '🕌',
    highlight: 'Lake Lanao highlands & Maranao cultural crafts',
    aliases: ['marawi', 'lake lanao', 'wao'],
  },
  {
    code: 'PH-MDN',
    name: 'Maguindanao del Norte',
    region: 'BARMM',
    islandGroup: 'mindanao',
    capital: 'Datu Odin Sinsuat',
    lat: 7.1867,
    lng: 124.229,
    mapRadius: 6.8,
    emoji: '🕌',
    highlight: 'Cotabato Grand Mosque & Blue Lagoon of Upi',
    aliases: ['cotabato city', 'datu odin sinsuat', 'upi', 'maguindanao'],
  },
  {
    code: 'PH-MDS',
    name: 'Maguindanao del Sur',
    region: 'BARMM',
    islandGroup: 'mindanao',
    capital: 'Buluan',
    lat: 6.8271,
    lng: 124.513,
    mapRadius: 6.8,
    emoji: '💗',
    highlight: 'Dimaukom Pink Mosque & Lake Buluan',
    aliases: ['buluan', 'datu saudi ampatuan', 'pink mosque'],
  },
  {
    code: 'PH-SLU',
    name: 'Sulu',
    region: 'BARMM',
    islandGroup: 'mindanao',
    capital: 'Jolo',
    lat: 5.977,
    lng: 121.0335,
    mapRadius: 5.8,
    emoji: '🌊',
    highlight: 'Jolo coral atolls, Tausug coffee & turquoise lagoons',
    aliases: ['jolo', 'patikul', 'mampallam'],
  },
  {
    code: 'PH-TAW',
    name: 'Tawi-Tawi',
    region: 'BARMM',
    islandGroup: 'mindanao',
    capital: 'Bongao',
    lat: 5.1338,
    lng: 119.9509,
    mapRadius: 5.8,
    emoji: '🏝️',
    highlight: 'Bud Bongao sacred peak, Panampangan Sandbar & Sitangkai',
    aliases: ['bongao', 'panampangan', 'bud bongao', 'simunul'],
  },
] as const;

export const PROVINCE_BY_CODE: Readonly<Record<string, PhilippineProvince>> =
  PHILIPPINE_PROVINCES.reduce<Record<string, PhilippineProvince>>((acc, province) => {
    acc[province.code] = province;
    return acc;
  }, {});

export function getProvinceByCode(code: string | null | undefined): PhilippineProvince | null {
  if (!code) {
    return null;
  }
  return PROVINCE_BY_CODE[code.trim().toUpperCase()] ?? null;
}

function normalizeSearchText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Matches a destination string (e.g. "Siargao", "El Nido, Palawan", "Baguio City")
 * against all 83 Philippine provinces and their destination aliases.
 */
export function matchProvinceFromText(
  ...candidates: (string | null | undefined)[]
): PhilippineProvince | null {
  const combined = candidates
    .filter((entry): entry is string => typeof entry === 'string' && entry.trim().length > 0)
    .map(normalizeSearchText)
    .join(' ');

  if (!combined) {
    return null;
  }

  // Pass 1: exact province name or code match
  for (const province of PHILIPPINE_PROVINCES) {
    const normName = normalizeSearchText(province.name);
    if (combined === normName || combined.includes(normName)) {
      return province;
    }
  }

  // Pass 2: exact/substring alias match (prioritize longest alias first to avoid false hits)
  let bestMatch: { province: PhilippineProvince; length: number } | null = null;
  for (const province of PHILIPPINE_PROVINCES) {
    for (const alias of province.aliases) {
      const normAlias = normalizeSearchText(alias);
      if (normAlias.length < 3) {
        continue;
      }
      const boundaryRegex = new RegExp(`(^|\\s)${normAlias.replace(/[-]/g, '\\-')}(\\s|$)`);
      if (boundaryRegex.test(combined)) {
        if (!bestMatch || normAlias.length > bestMatch.length) {
          bestMatch = { province, length: normAlias.length };
        }
      }
    }
  }

  return bestMatch?.province ?? null;
}

/**
 * Computes Mayi-style passport progress statistics across all 83 areas and each island group.
 */
export function computeProvinceStats(
  records: readonly Pick<VisitedProvince, 'province_code' | 'status' | 'deleted_at'>[]
): ProvincePassportStats {
  const activeByCode = new Map<string, 'visited' | 'wishlist'>();
  for (const record of records) {
    if (record.deleted_at) {
      continue;
    }
    const code = record.province_code.toUpperCase();
    if (PROVINCE_BY_CODE[code]) {
      activeByCode.set(code, record.status);
    }
  }

  const byIslandGroup: ProvincePassportStats['byIslandGroup'] = {
    luzon: { total: 0, visited: 0, wishlist: 0, percentage: 0 },
    visayas: { total: 0, visited: 0, wishlist: 0, percentage: 0 },
    mindanao: { total: 0, visited: 0, wishlist: 0, percentage: 0 },
  };

  let visitedCount = 0;
  let wishlistCount = 0;

  for (const province of PHILIPPINE_PROVINCES) {
    const group = byIslandGroup[province.islandGroup];
    group.total += 1;
    const status = activeByCode.get(province.code);
    if (status === 'visited') {
      group.visited += 1;
      visitedCount += 1;
    } else if (status === 'wishlist') {
      group.wishlist += 1;
      wishlistCount += 1;
    }
  }

  for (const group of Object.values(byIslandGroup)) {
    group.percentage = group.total > 0 ? Math.round((group.visited / group.total) * 100) : 0;
  }

  const totalProvinces = PHILIPPINE_PROVINCES.length;
  const percentage =
    totalProvinces > 0 ? Math.round((visitedCount / totalProvinces) * 100) : 0;

  return {
    totalProvinces,
    visitedCount,
    wishlistCount,
    percentage,
    byIslandGroup,
  };
}

export function getTravelerRank(visitedCount: number): TravelerRank {
  if (visitedCount >= 82) {
    return {
      title: 'Lakbay Legend',
      emoji: '👑',
      nextMilestone: null,
      tagline: 'Every corner of the archipelago stamped!',
    };
  }
  if (visitedCount >= 50) {
    return {
      title: 'Archipelago Master',
      emoji: '🧭',
      nextMilestone: 83,
      tagline: 'More than halfway across the Philippines.',
    };
  }
  if (visitedCount >= 25) {
    return {
      title: 'Island Hopper',
      emoji: '🏝️',
      nextMilestone: 50,
      tagline: 'A seasoned navigator of Luzon, Visayas & Mindanao.',
    };
  }
  if (visitedCount >= 10) {
    return {
      title: 'Trail Explorer',
      emoji: '🎒',
      nextMilestone: 25,
      tagline: 'Building serious stamps in your travel passport.',
    };
  }
  if (visitedCount >= 3) {
    return {
      title: 'Weekend Wanderer',
      emoji: '✈️',
      nextMilestone: 10,
      tagline: 'Collecting memories one province at a time.',
    };
  }
  return {
    title: 'First-Time Flyer',
    emoji: '🗺️',
    nextMilestone: 3,
    tagline: 'Tap any province to stamp your first adventures.',
  };
}

export interface DetectedProvinceTripMatch {
  province: PhilippineProvince;
  tripIds: string[];
  latestTripDate: string;
}

/**
 * Scans the user's trips and identifies Philippine provinces visited or planned.
 */
export function detectProvincesFromTrips(
  trips: readonly Pick<
    Trip,
    'id' | 'destination' | 'destination_region' | 'destination_country' | 'start_date' | 'province_code' | 'deleted_at'
  >[]
): DetectedProvinceTripMatch[] {
  const byCode = new Map<string, DetectedProvinceTripMatch>();

  for (const trip of trips) {
    if (trip.deleted_at) {
      continue;
    }
    const matched =
      getProvinceByCode(trip.province_code) ??
      matchProvinceFromText(trip.destination, trip.destination_region);

    if (!matched) {
      continue;
    }

    const existing = byCode.get(matched.code);
    if (existing) {
      existing.tripIds.push(trip.id);
      if (trip.start_date > existing.latestTripDate) {
        existing.latestTripDate = trip.start_date;
      }
    } else {
      byCode.set(matched.code, {
        province: matched,
        tripIds: [trip.id],
        latestTripDate: trip.start_date,
      });
    }
  }

  return Array.from(byCode.values());
}

/**
 * Projects a WGS-84 (lat, lng) coordinate onto the stylized Philippines SVG viewport.
 * Latitude range: 4.7°N to 21.0°N; Longitude range: 116.8°E to 126.9°E.
 */
export function projectPhCoordToSvg(
  lat: number,
  lng: number,
  width = 320,
  height = 500,
  padding = 22
): { x: number; y: number } {
  const minLng = 116.8;
  const maxLng = 126.9;
  const minLat = 4.7;
  const maxLat = 21.0;

  const usableW = width - padding * 2;
  const usableH = height - padding * 2;

  const normX = (lng - minLng) / (maxLng - minLng);
  const normY = (maxLat - lat) / (maxLat - minLat);

  return {
    x: Math.round((padding + Math.max(0, Math.min(1, normX)) * usableW) * 10) / 10,
    y: Math.round((padding + Math.max(0, Math.min(1, normY)) * usableH) * 10) / 10,
  };
}
