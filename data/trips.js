/* ============================================================
   Journee — sample seed data (TEMPLATE / empty starter build).
   This is the ONLY file with trip content. The profile is blank
   by design and the single trip below is a generic sample, so
   this build is safe to demo or share. Replace/extend with your
   own trips, or forward booking confirmations to fill it in.
   ============================================================ */

const IMG = "./assets";   // self-contained: images live in ./assets

export const DATA = {
  schema: 2,
  activeTripId: "sample-lisbon",
  profile: { name: "", home: "", homeCountry: "", passport: "", partners: [],
    advisory: { name: "Your government's travel advisory", url: "" } },

  trips: [
    /* ===================== SAMPLE TRIP — edit or delete me ===================== */
    {
      id: "sample-lisbon",
      title: "Weekend in Lisbon",
      subtitle: "Sample trip · edit or delete me",
      status: "active",
      start: "2026-09-18", end: "2026-09-20",
      cover: `${IMG}/sample-cover.jpg`,
      travellers: ["You"],

      briefing: { date: "2026-09-01",
        text: "This is a sample trip so you can see how Journee looks with data in it. Edit this trip, add your own, or forward a booking confirmation to make it yours.",
        action: { label: "Lisbon visitor guide", url: "https://www.visitlisboa.com/" } },

      cities: [
        {nm:"Lisbon",cc:"Portugal",ll:[38.7223,-9.1393],in:"2026-09-18",out:"2026-09-20",hotel:"Sample Hotel · Baixa",pay:"paid",img:`${IMG}/sample-cover.jpg`},
      ],

      trains: [],
      flights: [
        {date:"2026-09-18",from:"Home",to:"Lisbon (LIS)",fl:"—",who:"You",booked:false},
      ],
      segments: [],
      events: [
        {date:"2026-09-19",city:"Lisbon",title:"Tram 28 + Alfama wander",venue:"Alfama old town",status:"planned",cat:"Activities",note:"Sample event — replace with your own plans."},
      ],
      spend: [],
      deadlines: [],
      payments: [],
      taxi: [],
      onward: [],

      cityInfo: {
        "Lisbon": { weather:"Warm, sunny early autumn — low 20s°C. Light layers for breezy evenings by the river.",
          attractions:[
            {n:"Alfama & Tram 28",d:"Lisbon's oldest quarter — tile-clad lanes, miradouros and the classic yellow tram."},
            {n:"Belém",d:"Jerónimos Monastery, the riverside tower, and the original pastéis de nata."},
            {n:"Time Out Market",d:"One hall, dozens of the city's best kitchens — an easy first-night dinner."}],
          tips:["Grab a rechargeable Viva Viagem card for trams, metro and buses.","Wear grippy shoes — the cobbled calçada is steep and slippery.","Pastéis de nata are best warm with cinnamon."] },
      },

      prepRev: 1,
      prep: {
        "Before you fly":["Check your passport is valid","Sort travel insurance","Forward your booking confirmations to this trip"],
        "On the road":["Download an offline map","Keep a backup of your documents","Log spending in the Money tab"],
      },

      fx: { date:"2026-09-01", base:"EUR",
        rates:{EUR:1,USD:1.08,GBP:0.85,JPY:170.0,AUD:1.65} },

      budget: {
        pot:600, endEst:"2026-09-20", emergency:100,
        committed:[
          {what:"Sample hotel · 2 nights", amt:240, cat:"Accommodation"},
        ],
        stages:[
          {region:"Lisbon · daily living", days:3, daily:90},
        ],
        cats:[
          {k:"Accommodation",t:240},{k:"Food & Drinks",t:150},{k:"Transport",t:60},
          {k:"Activities",t:100},{k:"Misc",t:50},
        ],
      },

      intel: null,
      journal: [],
      docs: [],
    },
  ],

  /* ---- Emergency reference (Survive/Help mode). Generic starter set —
     add the countries you'll visit. cc values map via NORM in survive.js. ---- */
  emergency: [
    {country:"Portugal", flag:"🇵🇹", nums:[{n:"112",label:"All emergencies (EU)"}],
      note:"112 reaches police, ambulance and fire across the EU; English is usually supported.",
      embassy:"Register with your government's travel service before you go."},
    {country:"Spain", flag:"🇪🇸", nums:[{n:"112",label:"All emergencies (EU)"}],
      note:"112 works nationwide with multilingual operators.",
      embassy:"Contact your nearest embassy or consulate."},
  ],
};
