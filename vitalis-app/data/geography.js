/**
 * Authoritative geographical reference for Andhra Pradesh (26 districts)
 * and Telangana (33 districts).
 */

const AP_DISTRICTS = [
  { name: "Alluri Sitharama Raju", headquarters: "Paderu", lat: 18.0816, lng: 82.6606 },
  { name: "Anakapalli", headquarters: "Anakapalli", lat: 17.6913, lng: 83.0039 },
  { name: "Anantapuramu", headquarters: "Anantapur", lat: 14.6819, lng: 77.6006 },
  { name: "Annamayya", headquarters: "Rayachoti", lat: 14.0548, lng: 78.7517 },
  { name: "Bapatla", headquarters: "Bapatla", lat: 15.9044, lng: 80.4675 },
  { name: "Chittoor", headquarters: "Chittoor", lat: 13.2172, lng: 79.1003 },
  { name: "Dr. B.R. Ambedkar Konaseema", headquarters: "Amalapuram", lat: 16.5787, lng: 82.0061 },
  { name: "East Godavari", headquarters: "Rajamahendravaram", lat: 17.0005, lng: 81.8040 },
  { name: "Eluru", headquarters: "Eluru", lat: 16.7107, lng: 81.0952 },
  { name: "Guntur", headquarters: "Guntur", lat: 16.3067, lng: 80.4365 },
  { name: "Kakinada", headquarters: "Kakinada", lat: 16.9891, lng: 82.2475 },
  { name: "Krishna", headquarters: "Machilipatnam", lat: 16.1875, lng: 81.1389 },
  { name: "Kurnool", headquarters: "Kurnool", lat: 15.8281, lng: 78.0373 },
  { name: "Nandyal", headquarters: "Nandyal", lat: 15.4786, lng: 78.4836 },
  { name: "NTR", headquarters: "Vijayawada", lat: 16.5062, lng: 80.6480 },
  { name: "Palnadu", headquarters: "Narasaraopet", lat: 16.2348, lng: 80.0490 },
  { name: "Parvathipuram Manyam", headquarters: "Parvathipuram", lat: 18.7833, lng: 83.4250 },
  { name: "Prakasam", headquarters: "Ongole", lat: 15.5057, lng: 80.0499 },
  { name: "Sri Potti Sriramulu Nellore", headquarters: "Nellore", lat: 14.4426, lng: 79.9865 },
  { name: "Sri Sathya Sai", headquarters: "Puttaparthi", lat: 14.1652, lng: 77.8117 },
  { name: "Srikakulam", headquarters: "Srikakulam", lat: 18.2949, lng: 83.8938 },
  { name: "Tirupati", headquarters: "Tirupati", lat: 13.6288, lng: 79.4192 },
  { name: "Visakhapatnam", headquarters: "Visakhapatnam", lat: 17.6868, lng: 83.2185 },
  { name: "Vizianagaram", headquarters: "Vizianagaram", lat: 18.1067, lng: 83.3956 },
  { name: "West Godavari", headquarters: "Bhimavaram", lat: 16.5449, lng: 81.5212 },
  { name: "YSR Kadapa", headquarters: "Kadapa", lat: 14.4673, lng: 78.8242 },
];

const TS_DISTRICTS = [
  { name: "Adilabad", headquarters: "Adilabad", lat: 19.6641, lng: 78.5320 },
  { name: "Bhadradri Kothagudem", headquarters: "Kothagudem", lat: 17.5513, lng: 80.6197 },
  { name: "Hanumakonda", headquarters: "Hanumakonda", lat: 18.0000, lng: 79.5584 },
  { name: "Hyderabad", headquarters: "Hyderabad", lat: 17.3850, lng: 78.4867 },
  { name: "Jagtial", headquarters: "Jagtial", lat: 18.7895, lng: 78.9120 },
  { name: "Jangaon", headquarters: "Jangaon", lat: 17.7261, lng: 79.1520 },
  { name: "Jayashankar Bhupalpally", headquarters: "Bhupalpally", lat: 18.4357, lng: 79.8606 },
  { name: "Jogulamba Gadwal", headquarters: "Gadwal", lat: 16.2300, lng: 77.8000 },
  { name: "Kamareddy", headquarters: "Kamareddy", lat: 18.3203, lng: 78.3414 },
  { name: "Karimnagar", headquarters: "Karimnagar", lat: 18.4386, lng: 79.1288 },
  { name: "Khammam", headquarters: "Khammam", lat: 17.2473, lng: 80.1514 },
  { name: "Kumuram Bheem Asifabad", headquarters: "Asifabad", lat: 19.3600, lng: 79.2886 },
  { name: "Mahabubabad", headquarters: "Mahabubabad", lat: 17.5980, lng: 80.0020 },
  { name: "Mahabubnagar", headquarters: "Mahabubnagar", lat: 16.7488, lng: 78.0035 },
  { name: "Mancherial", headquarters: "Mancherial", lat: 18.8714, lng: 79.4443 },
  { name: "Medak", headquarters: "Medak", lat: 18.0460, lng: 78.2608 },
  { name: "Medchal-Malkajgiri", headquarters: "Shamirpet", lat: 17.5582, lng: 78.5739 },
  { name: "Mulugu", headquarters: "Mulugu", lat: 18.1920, lng: 79.9430 },
  { name: "Nagarkurnool", headquarters: "Nagarkurnool", lat: 16.4855, lng: 78.3210 },
  { name: "Nalgonda", headquarters: "Nalgonda", lat: 17.0575, lng: 79.2684 },
  { name: "Narayanpet", headquarters: "Narayanpet", lat: 16.7450, lng: 77.4960 },
  { name: "Nirmal", headquarters: "Nirmal", lat: 19.0964, lng: 78.3430 },
  { name: "Nizamabad", headquarters: "Nizamabad", lat: 18.6725, lng: 78.0941 },
  { name: "Peddapalli", headquarters: "Peddapalli", lat: 18.6156, lng: 79.3739 },
  { name: "Rajanna Sircilla", headquarters: "Sircilla", lat: 18.3890, lng: 78.8090 },
  { name: "Rangareddy", headquarters: "Shamshabad", lat: 17.2543, lng: 78.4000 },
  { name: "Sangareddy", headquarters: "Sangareddy", lat: 17.6194, lng: 78.0823 },
  { name: "Siddipet", headquarters: "Siddipet", lat: 18.1019, lng: 78.8520 },
  { name: "Suryapet", headquarters: "Suryapet", lat: 17.1314, lng: 79.6239 },
  { name: "Vikarabad", headquarters: "Vikarabad", lat: 17.3380, lng: 77.9040 },
  { name: "Wanaparthy", headquarters: "Wanaparthy", lat: 16.3610, lng: 78.0620 },
  { name: "Warangal", headquarters: "Warangal", lat: 17.9689, lng: 79.5941 },
  { name: "Yadadri Bhuvanagiri", headquarters: "Bhongir", lat: 17.5125, lng: 78.8886 },
];

const DISTRICT_ALIASES = {
  // Telangana aliases
  "jangoan": "Jangaon",
  "kumurambheem asifabad": "Kumuram Bheem Asifabad",
  "komaram bheem asifabad": "Kumuram Bheem Asifabad",
  "komaram bheem": "Kumuram Bheem Asifabad",
  "kumuram bheem": "Kumuram Bheem Asifabad",
  "ranga reddy": "Rangareddy",
  "rangareddi": "Rangareddy",
  "medchal malkajgiri": "Medchal-Malkajgiri",
  "medchal": "Medchal-Malkajgiri",
  "mahbubnagar": "Mahabubnagar",
  "hanamkonda": "Hanumakonda",
  "warangal urban": "Hanumakonda",
  "warangal rural": "Warangal",
  "yadadri": "Yadadri Bhuvanagiri",
  "bhadradri": "Bhadradri Kothagudem",
  "jayashankar": "Jayashankar Bhupalpally",
  "jogulamba": "Jogulamba Gadwal",
  "rajanna": "Rajanna Sircilla",
  // Andhra Pradesh aliases
  "anantapur": "Anantapuramu",
  "ananthapuramu": "Anantapuramu",
  "ananthapur": "Anantapuramu",
  "spsr nellore": "Sri Potti Sriramulu Nellore",
  "nellore": "Sri Potti Sriramulu Nellore",
  "sri potti sriramulu nellore": "Sri Potti Sriramulu Nellore",
  "kadapa": "YSR Kadapa",
  "ysr": "YSR Kadapa",
  "ysr district": "YSR Kadapa",
  "konaseema": "Dr. B.R. Ambedkar Konaseema",
  "dr br ambedkar konaseema": "Dr. B.R. Ambedkar Konaseema",
  "dr. b.r. ambedkar konaseema": "Dr. B.R. Ambedkar Konaseema",
  "alluri sitharama raju": "Alluri Sitharama Raju",
  "asr": "Alluri Sitharama Raju",
  "parvathipuram": "Parvathipuram Manyam",
  "manyam": "Parvathipuram Manyam",
  "ntr district": "NTR",
  "vijayawada": "NTR",
  "sri satya sai": "Sri Sathya Sai",
  "sathya sai": "Sri Sathya Sai",
  "anakapalle": "Anakapalli",
  "vizag": "Visakhapatnam",
};

const ALL_AP_DISTRICT_NAMES = new Set(AP_DISTRICTS.map((d) => d.name));
const ALL_TS_DISTRICT_NAMES = new Set(TS_DISTRICTS.map((d) => d.name));

function normalizeDistrictName(raw) {
  if (!raw || typeof raw !== "string") return null;
  const cleaned = raw.trim().replace(/\s+/g, " ");
  const lower = cleaned.toLowerCase();
  if (DISTRICT_ALIASES[lower]) return DISTRICT_ALIASES[lower];
  for (const d of AP_DISTRICTS) {
    if (d.name.toLowerCase() === lower) return d.name;
  }
  for (const d of TS_DISTRICTS) {
    if (d.name.toLowerCase() === lower) return d.name;
  }
  return cleaned;
}

function inferStateFromDistrict(districtName) {
  const norm = normalizeDistrictName(districtName);
  if (!norm) return null;
  if (ALL_AP_DISTRICT_NAMES.has(norm)) return "Andhra Pradesh";
  if (ALL_TS_DISTRICT_NAMES.has(norm)) return "Telangana";
  return null;
}

module.exports = {
  AP_DISTRICTS,
  TS_DISTRICTS,
  DISTRICT_ALIASES,
  ALL_AP_DISTRICT_NAMES,
  ALL_TS_DISTRICT_NAMES,
  normalizeDistrictName,
  inferStateFromDistrict,
};
