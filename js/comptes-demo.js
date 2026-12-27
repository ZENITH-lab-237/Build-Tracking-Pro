/**
 * comptes-demo.js — FICHIER GÉNÉRÉ par scripts/generer-comptes-demo.mjs (ne pas modifier à la main).
 *
 * Comptes de démonstration (personnes FICTIVES). Ce fichier ne contient PAS les mots de passe :
 * seulement leur empreinte (hachage PBKDF2 + sel). Les mots de passe en clair sont dans
 * prive/identifiants-demo.json, qui n'est jamais publié.
 */

export const COMPTES_DEMO = [
  {
    "id": "u_dg",
    "identifiant": "dg",
    "nom": "Jean-Marc Ekotto",
    "fonction": "Directeur général",
    "role": "dg",
    "chantiers": [],
    "actif": true,
    "doitChangerMdp": false,
    "mdp": {
      "algo": "PBKDF2-SHA256",
      "iterations": 600000,
      "sel": "8YP5M5htqSkg0muQvEl4MA==",
      "hash": "9lhp1wfWcU0ZolBLxdrRO9lRcoG/TL/jRfQreyQyIqk="
    }
  },
  {
    "id": "u_daf",
    "identifiant": "daf",
    "nom": "Solange Mbida",
    "fonction": "Directrice administrative et financière",
    "role": "daf",
    "chantiers": [],
    "actif": true,
    "doitChangerMdp": false,
    "mdp": {
      "algo": "PBKDF2-SHA256",
      "iterations": 600000,
      "sel": "vta1LV1SRtmyl73PBjatmw==",
      "hash": "PWn1jlRSxgAAFXYzvv53kBq6pj3DoZ/3Z9xlujuLJGU="
    }
  },
  {
    "id": "u_cpt",
    "identifiant": "comptable",
    "nom": "Mireille Ngo Bassa",
    "fonction": "Comptable",
    "role": "comptable",
    "chantiers": [],
    "actif": true,
    "doitChangerMdp": false,
    "mdp": {
      "algo": "PBKDF2-SHA256",
      "iterations": 600000,
      "sel": "leY1AH56Acb4W7x2aLwJ1w==",
      "hash": "guT/vlIcU9OGYlGItGtdkHxrEvE7eeCMOYcy97bXSE8="
    }
  },
  {
    "id": "u_sec",
    "identifiant": "secretariat",
    "nom": "Brigitte Essomba",
    "fonction": "Secrétaire de direction",
    "role": "secretaire",
    "chantiers": [],
    "actif": true,
    "doitChangerMdp": false,
    "mdp": {
      "algo": "PBKDF2-SHA256",
      "iterations": 600000,
      "sel": "tQYsNX8i3Hfgj08XtQOfYQ==",
      "hash": "wKORTEQMmHROxlw5URRQy1+EcwIwAAC+ulC41VJki1c="
    }
  },
  {
    "id": "u_dtech",
    "identifiant": "dtechnique",
    "nom": "Ing. Bertrand Nana",
    "fonction": "Directeur technique",
    "role": "directeur_technique",
    "chantiers": [],
    "actif": true,
    "doitChangerMdp": false,
    "mdp": {
      "algo": "PBKDF2-SHA256",
      "iterations": 600000,
      "sel": "AHIpK29TejGsEqvlG4OaSQ==",
      "hash": "SAodqi5X1j8E8RaKyldce89M1+0PN1PeyObdJ+uvxbk="
    }
  },
  {
    "id": "u_dt",
    "identifiant": "dtravaux",
    "nom": "Samuel Tchoua",
    "fonction": "Directeur des travaux",
    "role": "directeur_travaux",
    "chantiers": [],
    "actif": true,
    "doitChangerMdp": false,
    "mdp": {
      "algo": "PBKDF2-SHA256",
      "iterations": 600000,
      "sel": "p8Cu1ve6lT7LjzaY+noRpg==",
      "hash": "IPwoH0JbzqsjEXUkzUj66JLYN1VRMsl+lrF53uQynCM="
    }
  },
  {
    "id": "u_cdt1",
    "identifiant": "conducteur.fotso",
    "nom": "Arnaud Fotso",
    "fonction": "Conducteur de travaux",
    "role": "conducteur",
    "chantiers": [
      "ch_1",
      "ch_2"
    ],
    "actif": true,
    "doitChangerMdp": false,
    "mdp": {
      "algo": "PBKDF2-SHA256",
      "iterations": 600000,
      "sel": "15S9EtekYvTR7zQiDMPkxA==",
      "hash": "3tiWAdi0ihTozFI3/2TXJ0vDPzFuGLqBAQsk+AAGISQ="
    }
  },
  {
    "id": "u_cdt2",
    "identifiant": "conducteur.abena",
    "nom": "Clarisse Abena",
    "fonction": "Conductrice de travaux",
    "role": "conducteur",
    "chantiers": [
      "ch_3"
    ],
    "actif": true,
    "doitChangerMdp": false,
    "mdp": {
      "algo": "PBKDF2-SHA256",
      "iterations": 600000,
      "sel": "PRv2HYQo3AZ7Xi62qTH2kQ==",
      "hash": "my7a6mqnUYe/npz65eRkJnOKCdEODEdYXUNqTXaYk88="
    }
  },
  {
    "id": "u_chf1",
    "identifiant": "chef.nkoulou",
    "nom": "Paul Nkoulou",
    "fonction": "Chef de chantier",
    "role": "chef_chantier",
    "chantiers": [
      "ch_1"
    ],
    "actif": true,
    "doitChangerMdp": false,
    "mdp": {
      "algo": "PBKDF2-SHA256",
      "iterations": 600000,
      "sel": "IFhmwJKsYhseDSNwrCRDUQ==",
      "hash": "iUMzoT6+O6bO9tR9GfPMjRL77+9TF3FUqMJ7FxPImiA="
    }
  },
  {
    "id": "u_chf2",
    "identifiant": "chef.bello",
    "nom": "Aminatou Bello",
    "fonction": "Cheffe de chantier",
    "role": "chef_chantier",
    "chantiers": [
      "ch_2"
    ],
    "actif": true,
    "doitChangerMdp": false,
    "mdp": {
      "algo": "PBKDF2-SHA256",
      "iterations": 600000,
      "sel": "XvHYoq29f5RGl2RRDfUgsQ==",
      "hash": "EwQmwDWaUVmzcXsY3wh+vEmCLp+0HWHFmeSLnz873+k="
    }
  },
  {
    "id": "u_chf3",
    "identifiant": "chef.manga",
    "nom": "Hervé Manga",
    "fonction": "Chef de chantier",
    "role": "chef_chantier",
    "chantiers": [
      "ch_3"
    ],
    "actif": true,
    "doitChangerMdp": false,
    "mdp": {
      "algo": "PBKDF2-SHA256",
      "iterations": 600000,
      "sel": "Rfsr5UvweWAio1y2WOoy3g==",
      "hash": "9pes0tGnR3eKBliHb5qgbd3VyRjbEhhgmtTx9yUnBVc="
    }
  },
  {
    "id": "u_ach",
    "identifiant": "achats",
    "nom": "Rodrigue Kamga",
    "fonction": "Responsable des achats",
    "role": "responsable_achats",
    "chantiers": [],
    "actif": true,
    "doitChangerMdp": false,
    "mdp": {
      "algo": "PBKDF2-SHA256",
      "iterations": 600000,
      "sel": "eCxnoYfL76GmFOciEJn5iw==",
      "hash": "OGxGNWNemCqRgPLu0nNm9dEbaZSukacZzqt8AQHYe3E="
    }
  },
  {
    "id": "u_mag",
    "identifiant": "magasin",
    "nom": "Thierry Owona",
    "fonction": "Magasinier",
    "role": "magasinier",
    "chantiers": [
      "ch_1",
      "ch_2",
      "ch_3"
    ],
    "actif": true,
    "doitChangerMdp": false,
    "mdp": {
      "algo": "PBKDF2-SHA256",
      "iterations": 600000,
      "sel": "Q3xsMwc1yDmoOqD51fTcAg==",
      "hash": "jzXd4UubbDiTWAsaolR0SFcfpq1K2BhaKOZa3NvIDiw="
    }
  },
  {
    "id": "u_mat",
    "identifiant": "materiel",
    "nom": "Ibrahim Moussa",
    "fonction": "Responsable du matériel",
    "role": "responsable_materiel",
    "chantiers": [
      "ch_1",
      "ch_2",
      "ch_3"
    ],
    "actif": true,
    "doitChangerMdp": false,
    "mdp": {
      "algo": "PBKDF2-SHA256",
      "iterations": 600000,
      "sel": "VsT/qFBdQUGUO2d9GDsw/g==",
      "hash": "uv5BPLWslhs+xU+PDUFgSFKb1XZGdGvnm+1ePr8d/18="
    }
  },
  {
    "id": "u_com",
    "identifiant": "commercial",
    "nom": "Nadège Fouda",
    "fonction": "Commerciale",
    "role": "commercial",
    "chantiers": [],
    "actif": true,
    "doitChangerMdp": false,
    "mdp": {
      "algo": "PBKDF2-SHA256",
      "iterations": 600000,
      "sel": "OZTWojO8IuL/xAOU4xhKIw==",
      "hash": "Lcqyhb9EKYM0v4D5VF8r7qfbugHqMHDaRNV/Mi9MMN8="
    }
  },
  {
    "id": "u_prod",
    "identifiant": "production",
    "nom": "Didier Eyenga",
    "fonction": "Responsable de production (préfabrication)",
    "role": "responsable_production",
    "chantiers": [],
    "actif": true,
    "doitChangerMdp": false,
    "mdp": {
      "algo": "PBKDF2-SHA256",
      "iterations": 600000,
      "sel": "y9QXpYbbyaIs0ji69o+3uA==",
      "hash": "VQEw5s4UL8UC1HXaEkLBV2VGadSlOVjpztMxAXkfSTI="
    }
  },
  {
    "id": "u_qhse",
    "identifiant": "qhse",
    "nom": "Estelle Njoya",
    "fonction": "Responsable QHSE",
    "role": "qhse",
    "chantiers": [],
    "actif": true,
    "doitChangerMdp": false,
    "mdp": {
      "algo": "PBKDF2-SHA256",
      "iterations": 600000,
      "sel": "D75iO+FNtan0L9vs8BLZMw==",
      "hash": "QuA8RJ+xe10ORwFCjvX8gkSZFOElYggnf0QGeKUaWJM="
    }
  },
  {
    "id": "u_eq1",
    "identifiant": "equipe.mvondo",
    "nom": "Luc Mvondo",
    "fonction": "Chef d'équipe maçons",
    "role": "equipe",
    "chantiers": [
      "ch_1"
    ],
    "actif": true,
    "doitChangerMdp": false,
    "mdp": {
      "algo": "PBKDF2-SHA256",
      "iterations": 600000,
      "sel": "lqu+/sCLrEaKTVV4MBt12g==",
      "hash": "VrF1mr6Qf1s0EZkVS4094RH/WvYgmqPYB4UPATwGAZQ="
    }
  },
  {
    "id": "u_eq2",
    "identifiant": "equipe.atangana",
    "nom": "Serge Atangana",
    "fonction": "Ferrailleur",
    "role": "equipe",
    "chantiers": [
      "ch_1"
    ],
    "actif": true,
    "doitChangerMdp": false,
    "mdp": {
      "algo": "PBKDF2-SHA256",
      "iterations": 600000,
      "sel": "gb2dZid/T/9JMK6viDy5pg==",
      "hash": "EaeLZhm4/uaTv7SuP5iQDlBPJ5/h4qZS79nCx8uIciI="
    }
  },
  {
    "id": "u_eq3",
    "identifiant": "equipe.tabi",
    "nom": "Odile Tabi",
    "fonction": "Électricienne",
    "role": "equipe",
    "chantiers": [
      "ch_2"
    ],
    "actif": true,
    "doitChangerMdp": false,
    "mdp": {
      "algo": "PBKDF2-SHA256",
      "iterations": 600000,
      "sel": "aGwXH4zyVQ8vlNyasrEDIQ==",
      "hash": "Pp80qWrz4Jpz+V8x8vaZIvMRGZEs0U4Xufx+jKmvWf4="
    }
  },
  {
    "id": "u_eq4",
    "identifiant": "equipe.ndongo",
    "nom": "Martin Ndongo",
    "fonction": "Ouvrier journalier",
    "role": "equipe",
    "chantiers": [
      "ch_3"
    ],
    "actif": true,
    "doitChangerMdp": false,
    "mdp": {
      "algo": "PBKDF2-SHA256",
      "iterations": 600000,
      "sel": "BhwmVwk9xWkEHvdM7XwcWQ==",
      "hash": "DvYIn/GkWomQNCuagsaLyQ2P+C9yukQP0rrCRUs5EPE="
    }
  },
  {
    "id": "u_dev",
    "identifiant": "dev.maintenance",
    "nom": "Équipe technique",
    "fonction": "Maintenance et développement",
    "role": "developpeur",
    "chantiers": [],
    "actif": true,
    "doitChangerMdp": false,
    "mdp": {
      "algo": "PBKDF2-SHA256",
      "iterations": 600000,
      "sel": "0Lly8pbxjNVUvj9nAcbv+A==",
      "hash": "dD/nch4Ikbt5vb3CAtpTt989Csdw4wsLfZu0o6iTUYM="
    }
  }
];
