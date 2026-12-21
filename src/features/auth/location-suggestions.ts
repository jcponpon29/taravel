export interface HomeBaseLocation {
  name: string;
  region: string;
  country: string;
  aliases?: readonly string[];
}

export interface HomeBaseSuggestion {
  id: string;
  name: string;
  region: string;
  country: string;
  subtitle: string;
  score: number;
}

export const HOME_BASE_LOCATIONS: readonly HomeBaseLocation[] = [
  // Metro Manila (NCR), Philippines
  { name: 'Manila', region: 'Metro Manila', country: 'Philippines', aliases: ['maynila', 'ncr'] },
  { name: 'Quezon City', region: 'Metro Manila', country: 'Philippines', aliases: ['qc', 'kyusi'] },
  {
    name: 'Caloocan City',
    region: 'Metro Manila',
    country: 'Philippines',
    aliases: ['caloocan', 'kalookan'],
  },
  { name: 'Makati', region: 'Metro Manila', country: 'Philippines', aliases: ['makati city'] },
  {
    name: 'Taguig',
    region: 'Metro Manila',
    country: 'Philippines',
    aliases: ['taguig city', 'bgc', 'bonifacio global city'],
  },
  { name: 'Pasig', region: 'Metro Manila', country: 'Philippines', aliases: ['pasig city', 'ortigas'] },
  {
    name: 'Mandaluyong',
    region: 'Metro Manila',
    country: 'Philippines',
    aliases: ['mandaluyong city', 'manda'],
  },
  {
    name: 'Parañaque',
    region: 'Metro Manila',
    country: 'Philippines',
    aliases: ['paranaque', 'paranaque city', 'bf homes'],
  },
  {
    name: 'Las Piñas',
    region: 'Metro Manila',
    country: 'Philippines',
    aliases: ['las pinas', 'las pinas city'],
  },
  {
    name: 'Muntinlupa',
    region: 'Metro Manila',
    country: 'Philippines',
    aliases: ['muntinlupa city', 'alabang'],
  },
  { name: 'Marikina', region: 'Metro Manila', country: 'Philippines', aliases: ['marikina city'] },
  { name: 'Pasay', region: 'Metro Manila', country: 'Philippines', aliases: ['pasay city', 'moa'] },
  {
    name: 'Valenzuela',
    region: 'Metro Manila',
    country: 'Philippines',
    aliases: ['valenzuela city'],
  },
  { name: 'Malabon', region: 'Metro Manila', country: 'Philippines', aliases: ['malabon city'] },
  { name: 'Navotas', region: 'Metro Manila', country: 'Philippines', aliases: ['navotas city'] },
  {
    name: 'San Juan',
    region: 'Metro Manila',
    country: 'Philippines',
    aliases: ['san juan city', 'greenhills'],
  },
  { name: 'Pateros', region: 'Metro Manila', country: 'Philippines' },

  // Major Philippine Cities & Travel Hubs
  { name: 'Antipolo', region: 'Rizal', country: 'Philippines', aliases: ['antipolo city'] },
  { name: 'Cainta', region: 'Rizal', country: 'Philippines' },
  { name: 'Taytay', region: 'Rizal', country: 'Philippines' },
  { name: 'Bacoor', region: 'Cavite', country: 'Philippines' },
  { name: 'Imus', region: 'Cavite', country: 'Philippines' },
  { name: 'Dasmariñas', region: 'Cavite', country: 'Philippines', aliases: ['dasmarinas', 'dasma'] },
  { name: 'Tagaytay', region: 'Cavite', country: 'Philippines' },
  { name: 'Santa Rosa', region: 'Laguna', country: 'Philippines', aliases: ['sta rosa', 'nuvali'] },
  { name: 'Calamba', region: 'Laguna', country: 'Philippines' },
  { name: 'San Pedro', region: 'Laguna', country: 'Philippines' },
  { name: 'Biñan', region: 'Laguna', country: 'Philippines', aliases: ['binan'] },
  { name: 'Batangas City', region: 'Batangas', country: 'Philippines', aliases: ['batangas'] },
  { name: 'Lipa', region: 'Batangas', country: 'Philippines', aliases: ['lipa city'] },
  { name: 'Malolos', region: 'Bulacan', country: 'Philippines' },
  { name: 'Meycauayan', region: 'Bulacan', country: 'Philippines' },
  { name: 'San Jose del Monte', region: 'Bulacan', country: 'Philippines', aliases: ['sjdm'] },
  { name: 'Angeles', region: 'Pampanga', country: 'Philippines', aliases: ['angeles city', 'clark'] },
  { name: 'San Fernando', region: 'Pampanga', country: 'Philippines' },
  { name: 'Olongapo', region: 'Zambales', country: 'Philippines', aliases: ['subic'] },
  { name: 'Baguio', region: 'Benguet', country: 'Philippines', aliases: ['baguio city'] },
  { name: 'Dagupan', region: 'Pangasinan', country: 'Philippines' },
  { name: 'La Union', region: 'Ilocos', country: 'Philippines', aliases: ['elyu', 'san juan la union'] },
  { name: 'Vigan', region: 'Ilocos Sur', country: 'Philippines' },
  { name: 'Laoag', region: 'Ilocos Norte', country: 'Philippines' },
  { name: 'Naga', region: 'Camarines Sur', country: 'Philippines', aliases: ['naga city'] },
  { name: 'Legazpi', region: 'Albay', country: 'Philippines', aliases: ['legazpi city', 'mayon'] },
  { name: 'Cebu City', region: 'Cebu', country: 'Philippines', aliases: ['cebu'] },
  { name: 'Lapu-Lapu City', region: 'Cebu', country: 'Philippines', aliases: ['mactan'] },
  { name: 'Mandaue', region: 'Cebu', country: 'Philippines', aliases: ['mandaue city'] },
  { name: 'Iloilo City', region: 'Iloilo', country: 'Philippines', aliases: ['iloilo'] },
  { name: 'Bacolod', region: 'Negros Occidental', country: 'Philippines', aliases: ['bacolod city'] },
  { name: 'Dumaguete', region: 'Negros Oriental', country: 'Philippines' },
  { name: 'Tagbilaran', region: 'Bohol', country: 'Philippines', aliases: ['bohol', 'panglao'] },
  { name: 'Boracay', region: 'Aklan', country: 'Philippines', aliases: ['malay', 'caticlan'] },
  { name: 'Tacloban', region: 'Leyte', country: 'Philippines' },
  { name: 'Puerto Princesa', region: 'Palawan', country: 'Philippines', aliases: ['palawan'] },
  { name: 'El Nido', region: 'Palawan', country: 'Philippines' },
  { name: 'Coron', region: 'Palawan', country: 'Philippines' },
  { name: 'Davao City', region: 'Davao del Sur', country: 'Philippines', aliases: ['davao'] },
  {
    name: 'Cagayan de Oro',
    region: 'Misamis Oriental',
    country: 'Philippines',
    aliases: ['cdo'],
  },
  { name: 'Siargao', region: 'Surigao del Norte', country: 'Philippines', aliases: ['general luna'] },
  { name: 'Zamboanga City', region: 'Zamboanga', country: 'Philippines', aliases: ['zamboanga'] },
  { name: 'General Santos', region: 'South Cotabato', country: 'Philippines', aliases: ['gensan'] },
  { name: 'Butuan', region: 'Agusan del Norte', country: 'Philippines' },

  // East & Southeast Asia
  { name: 'Tokyo', region: 'Kanto', country: 'Japan', aliases: ['shibuya', 'shinjuku'] },
  { name: 'Osaka', region: 'Kansai', country: 'Japan' },
  { name: 'Kyoto', region: 'Kansai', country: 'Japan' },
  { name: 'Sapporo', region: 'Hokkaido', country: 'Japan' },
  { name: 'Fukuoka', region: 'Kyushu', country: 'Japan' },
  { name: 'Nagoya', region: 'Chubu', country: 'Japan' },
  { name: 'Okinawa', region: 'Kyushu', country: 'Japan', aliases: ['naha'] },
  { name: 'Seoul', region: 'Capital Area', country: 'South Korea' },
  { name: 'Busan', region: 'Yeongnam', country: 'South Korea' },
  { name: 'Jeju', region: 'Jeju Island', country: 'South Korea' },
  { name: 'Singapore', region: 'Central', country: 'Singapore', aliases: ['sg', 'lion city'] },
  { name: 'Bangkok', region: 'Central', country: 'Thailand', aliases: ['bkk'] },
  { name: 'Chiang Mai', region: 'Northern', country: 'Thailand' },
  { name: 'Phuket', region: 'Southern', country: 'Thailand' },
  { name: 'Kuala Lumpur', region: 'Federal Territory', country: 'Malaysia', aliases: ['kl'] },
  { name: 'Penang', region: 'Northern', country: 'Malaysia', aliases: ['george town'] },
  { name: 'Jakarta', region: 'Java', country: 'Indonesia' },
  { name: 'Bali', region: 'Lesser Sunda', country: 'Indonesia', aliases: ['denpasar', 'ubud', 'canggu'] },
  { name: 'Ho Chi Minh City', region: 'Southern', country: 'Vietnam', aliases: ['saigon', 'hcmc'] },
  { name: 'Hanoi', region: 'Northern', country: 'Vietnam' },
  { name: 'Da Nang', region: 'Central', country: 'Vietnam', aliases: ['hoi an'] },
  { name: 'Taipei', region: 'Northern', country: 'Taiwan' },
  { name: 'Kaohsiung', region: 'Southern', country: 'Taiwan' },
  { name: 'Hong Kong', region: 'SAR', country: 'China', aliases: ['hk'] },
  { name: 'Macau', region: 'SAR', country: 'China' },
  { name: 'Shanghai', region: 'East China', country: 'China' },
  { name: 'Beijing', region: 'North China', country: 'China' },
  { name: 'Shenzhen', region: 'Guangdong', country: 'China' },

  // Oceania
  { name: 'Sydney', region: 'New South Wales', country: 'Australia' },
  { name: 'Melbourne', region: 'Victoria', country: 'Australia' },
  { name: 'Brisbane', region: 'Queensland', country: 'Australia' },
  { name: 'Perth', region: 'Western Australia', country: 'Australia' },
  { name: 'Auckland', region: 'North Island', country: 'New Zealand' },
  { name: 'Queenstown', region: 'South Island', country: 'New Zealand' },

  // North America
  { name: 'New York', region: 'New York', country: 'United States', aliases: ['nyc', 'manhattan', 'brooklyn'] },
  { name: 'Los Angeles', region: 'California', country: 'United States', aliases: ['la'] },
  { name: 'San Francisco', region: 'California', country: 'United States', aliases: ['sf', 'bay area'] },
  { name: 'San Diego', region: 'California', country: 'United States' },
  { name: 'Seattle', region: 'Washington', country: 'United States' },
  { name: 'Chicago', region: 'Illinois', country: 'United States' },
  { name: 'Miami', region: 'Florida', country: 'United States' },
  { name: 'Austin', region: 'Texas', country: 'United States' },
  { name: 'Boston', region: 'Massachusetts', country: 'United States' },
  { name: 'Las Vegas', region: 'Nevada', country: 'United States', aliases: ['vegas'] },
  { name: 'Honolulu', region: 'Hawaii', country: 'United States', aliases: ['hawaii'] },
  { name: 'Toronto', region: 'Ontario', country: 'Canada' },
  { name: 'Vancouver', region: 'British Columbia', country: 'Canada' },
  { name: 'Montreal', region: 'Quebec', country: 'Canada' },
  { name: 'Calgary', region: 'Alberta', country: 'Canada' },
  { name: 'Mexico City', region: 'CDMX', country: 'Mexico', aliases: ['cdmx'] },
  { name: 'Cancun', region: 'Quintana Roo', country: 'Mexico' },

  // Europe
  { name: 'London', region: 'England', country: 'United Kingdom', aliases: ['uk'] },
  { name: 'Edinburgh', region: 'Scotland', country: 'United Kingdom' },
  { name: 'Manchester', region: 'England', country: 'United Kingdom' },
  { name: 'Dublin', region: 'Leinster', country: 'Ireland' },
  { name: 'Paris', region: 'Île-de-France', country: 'France' },
  { name: 'Nice', region: 'Provence', country: 'France' },
  { name: 'Rome', region: 'Lazio', country: 'Italy', aliases: ['roma'] },
  { name: 'Milan', region: 'Lombardy', country: 'Italy', aliases: ['milano'] },
  { name: 'Florence', region: 'Tuscany', country: 'Italy', aliases: ['firenze'] },
  { name: 'Venice', region: 'Veneto', country: 'Italy', aliases: ['venezia'] },
  { name: 'Barcelona', region: 'Catalonia', country: 'Spain' },
  { name: 'Madrid', region: 'Community of Madrid', country: 'Spain' },
  { name: 'Lisbon', region: 'Estremadura', country: 'Portugal' },
  { name: 'Amsterdam', region: 'North Holland', country: 'Netherlands' },
  { name: 'Berlin', region: 'Berlin', country: 'Germany' },
  { name: 'Munich', region: 'Bavaria', country: 'Germany' },
  { name: 'Zurich', region: 'Zurich', country: 'Switzerland' },
  { name: 'Geneva', region: 'Geneva', country: 'Switzerland' },
  { name: 'Vienna', region: 'Vienna', country: 'Austria' },
  { name: 'Prague', region: 'Bohemia', country: 'Czechia' },
  { name: 'Athens', region: 'Attica', country: 'Greece' },
  { name: 'Santorini', region: 'Cyclades', country: 'Greece' },
  { name: 'Istanbul', region: 'Marmara', country: 'Turkey' },
  { name: 'Stockholm', region: 'Uppland', country: 'Sweden' },
  { name: 'Copenhagen', region: 'Capital Region', country: 'Denmark' },
  { name: 'Reykjavik', region: 'Capital Region', country: 'Iceland' },

  // Middle East, South Asia, South America & Africa
  { name: 'Dubai', region: 'Dubai', country: 'United Arab Emirates', aliases: ['uae'] },
  { name: 'Abu Dhabi', region: 'Abu Dhabi', country: 'United Arab Emirates' },
  { name: 'Doha', region: 'Ad-Dawhah', country: 'Qatar' },
  { name: 'Riyadh', region: 'Riyadh', country: 'Saudi Arabia' },
  { name: 'Mumbai', region: 'Maharashtra', country: 'India', aliases: ['bombay'] },
  { name: 'New Delhi', region: 'Delhi', country: 'India', aliases: ['delhi'] },
  { name: 'Bengaluru', region: 'Karnataka', country: 'India', aliases: ['bangalore'] },
  { name: 'São Paulo', region: 'São Paulo', country: 'Brazil', aliases: ['sao paulo'] },
  { name: 'Rio de Janeiro', region: 'Rio de Janeiro', country: 'Brazil', aliases: ['rio'] },
  { name: 'Buenos Aires', region: 'Buenos Aires', country: 'Argentina' },
  { name: 'Lima', region: 'Lima', country: 'Peru' },
  { name: 'Cape Town', region: 'Western Cape', country: 'South Africa' },
  { name: 'Cairo', region: 'Cairo', country: 'Egypt' },
  { name: 'Marrakech', region: 'Marrakesh-Safi', country: 'Morocco' },
];

function normalizeSearchText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function levenshteinDistance(a: string, b: string): number {
  if (a === b) {
    return 0;
  }
  if (a.length === 0) {
    return b.length;
  }
  if (b.length === 0) {
    return a.length;
  }

  let prev = new Array<number>(b.length + 1);
  let curr = new Array<number>(b.length + 1);

  for (let j = 0; j <= b.length; j += 1) {
    prev[j] = j;
  }

  for (let i = 1; i <= a.length; i += 1) {
    curr[0] = i;
    const aChar = a.charCodeAt(i - 1);
    for (let j = 1; j <= b.length; j += 1) {
      const cost = aChar === b.charCodeAt(j - 1) ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    const swap = prev;
    prev = curr;
    curr = swap;
  }

  return prev[b.length];
}

function isOrderedSubsequence(query: string, target: string): boolean {
  let qi = 0;
  for (let ti = 0; ti < target.length && qi < query.length; ti += 1) {
    if (query[qi] === target[ti]) {
      qi += 1;
    }
  }
  return qi === query.length;
}

function scoreLocation(query: string, loc: HomeBaseLocation): number {
  const normName = normalizeSearchText(loc.name);
  const normRegion = normalizeSearchText(loc.region);
  const normCountry = normalizeSearchText(loc.country);
  const normFull = `${normName} ${normRegion} ${normCountry}`;
  const normAliases = (loc.aliases ?? []).map(normalizeSearchText);

  // Tier 1: Exact name or alias match
  if (normName === query) {
    return 1000;
  }
  if (normAliases.includes(query)) {
    return 960;
  }

  // Tier 2: Direct prefix on city name or alias
  if (normName.startsWith(query)) {
    return 900 - Math.min(40, normName.length - query.length);
  }
  for (const alias of normAliases) {
    if (alias.startsWith(query)) {
      return 860 - Math.min(40, alias.length - query.length);
    }
  }

  // Tier 3: Word-boundary prefix inside city name or alias
  const nameWords = normName.split(' ');
  if (nameWords.some((word) => word.startsWith(query))) {
    return 780;
  }
  if (normAliases.some((alias) => alias.split(' ').some((word) => word.startsWith(query)))) {
    return 740;
  }

  // Tier 4: Region or country prefix
  if (normRegion.startsWith(query) || normCountry.startsWith(query)) {
    return 660;
  }

  // Tier 5: Substring match inside name, alias, or full location string
  if (normName.includes(query)) {
    return 600 - normName.indexOf(query) * 2;
  }
  if (normAliases.some((alias) => alias.includes(query))) {
    return 560;
  }
  if (normFull.includes(query)) {
    return 500;
  }

  // Tier 6: Typo-tolerant fuzzy similarity (for queries >= 3 chars)
  if (query.length >= 3) {
    const candidates = [normName, ...nameWords, ...normAliases];
    let bestDistance = Number.POSITIVE_INFINITY;

    for (const candidate of candidates) {
      if (!candidate) {
        continue;
      }
      const prefixSlice = candidate.slice(0, Math.min(candidate.length, query.length + 2));
      const distance = Math.min(
        levenshteinDistance(query, candidate),
        levenshteinDistance(query, prefixSlice)
      );
      if (distance < bestDistance) {
        bestDistance = distance;
      }
    }

    const maxAllowedDistance = query.length <= 4 ? 1 : query.length <= 7 ? 2 : 3;
    if (bestDistance <= maxAllowedDistance) {
      return 420 - bestDistance * 60;
    }

    const compactQuery = query.replace(/\s+/g, '');
    const compactName = normName.replace(/\s+/g, '');
    if (compactQuery.length >= 3 && isOrderedSubsequence(compactQuery, compactName)) {
      return 260 - Math.min(80, compactName.length - compactQuery.length);
    }
  }

  return 0;
}

export function searchHomeBaseLocations(
  rawQuery: string,
  limit = 6
): HomeBaseSuggestion[] {
  const query = normalizeSearchText(rawQuery);
  if (!query) {
    return [];
  }

  const scored: HomeBaseSuggestion[] = [];

  for (const loc of HOME_BASE_LOCATIONS) {
    const score = scoreLocation(query, loc);
    if (score > 0) {
      scored.push({
        id: `${loc.name}::${loc.region}::${loc.country}`,
        name: loc.name,
        region: loc.region,
        country: loc.country,
        subtitle:
          loc.region.toLowerCase() === loc.country.toLowerCase()
            ? loc.country
            : `${loc.region}, ${loc.country}`,
        score,
      });
    }
  }

  scored.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  return scored.slice(0, limit);
}
