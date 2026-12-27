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
      "iterations": 100000,
      "sel": "qLyPtGVMg8DhxW7QbHUfoA==",
      "hash": "eBmUXsSKpl2XOm4FjnPW305rrCP8njqSCQfA+PCc7K4="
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
      "iterations": 100000,
      "sel": "9C13JTjKz5ev9wZ9zsS9Sg==",
      "hash": "XWSxbjOpgzUDy7S0/Mi9pOUVPcKQi1U7sZw5kklJ724="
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
      "iterations": 100000,
      "sel": "nW3f31ql38FSOd42dADonQ==",
      "hash": "xCo90mofEGk2DDXK05JU+RiU6KLHukVggoZymOr8MVo="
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
      "iterations": 100000,
      "sel": "sLHLFA5ugrMr8WkJO+T3yQ==",
      "hash": "I/bn1wTG1tqL4adFiTVWxOXNvgzl2j1mcZOV//vOtpY="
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
      "iterations": 100000,
      "sel": "iTgAzq7FxdAc1k9/3cQthg==",
      "hash": "wu42fR/XgDXeK5aTLcUrW8llreGvMrZqAGQO791Oko0="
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
      "iterations": 100000,
      "sel": "OuIu1V5f0coyjAE8F8M1JA==",
      "hash": "6Uyea2Ea8e8EJlPeztLbrTE8VT1t1YTETwwTELm0/ao="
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
      "iterations": 100000,
      "sel": "RKBArT7iAvsoKe0qgZJaFw==",
      "hash": "UCb7tyB/d7tQEc/kWmpZyVEv8Z+LN2olb9u7PHuHmGo="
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
      "iterations": 100000,
      "sel": "SKpzr94JZr8kA8G9avfrrw==",
      "hash": "eaYJ8B4EuR59qk7bRBqGXC33rXXgK5U0JiUxFRA/dpY="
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
      "iterations": 100000,
      "sel": "pcMskH945raYYXzCv0p7Vg==",
      "hash": "AqIY/j7l9hkDZtE9LjR7SHy7Cb8avOlA1aUJ488ZKpw="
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
      "iterations": 100000,
      "sel": "4J5jUURM0aTcSTlXovcOjg==",
      "hash": "ZyM5XKB0CyXFy2ROMyMszQEmvAvWkqW139aaBsu6Nr0="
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
      "iterations": 100000,
      "sel": "aOZEWGEjDqB+cbdzqRHN0g==",
      "hash": "l+eStr4gn3VcErtAkDXO+alKKsSM1Bsa2JQzAnRv0x0="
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
      "iterations": 100000,
      "sel": "/Ghf867SD18aZ109b6kXFw==",
      "hash": "3vS58FH/zSyo24Ned/1VBQ1ddCk7dQfclk7S+y9BnfA="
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
      "iterations": 100000,
      "sel": "8mThJirYNjyp5KhXDMQe8Q==",
      "hash": "hUeE3Dsz5/u8GaQtcTYYlxaqrW2E64ex8I0YExJypBg="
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
      "iterations": 100000,
      "sel": "C0OszNAvRgjrqYNmWQ37zA==",
      "hash": "G1sP0TPWTMEDYSUZPe9y/9sALpeeSSR3ZPOVXhW02gU="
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
      "iterations": 100000,
      "sel": "3YmrfsWyeToq5AqOMPSVUA==",
      "hash": "u8oZWknCdj1+KBskLevF7CNm7/OfL8FxgDrR2g+tGdA="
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
      "iterations": 100000,
      "sel": "/NYG+TfN2Jp/8TTXKPtz6g==",
      "hash": "pFaO5nqC7mznUlt9sJT/Nm3E+nkLFZier6iH0JvSXKU="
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
      "iterations": 100000,
      "sel": "1ngen1K35kgiGnUzxYaGtA==",
      "hash": "aSQavO+W8ht5CEuihmeXR0SGwpT4gG0rEOdE+suzvzQ="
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
      "iterations": 100000,
      "sel": "GFHRhJrSPGFaAMz/PPvXGw==",
      "hash": "20GvvlYVKTgG0nwUzUZoVJOgLfMaAhG9og77cNZpQNo="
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
      "iterations": 100000,
      "sel": "4hxC+ck+yjiyPiddrW6NoQ==",
      "hash": "pbmgHBHeVmR7dektUwsjICPVjMjLqIR/uQHlJ1WFI18="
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
      "iterations": 100000,
      "sel": "0VoGElSf98PjHYxMt9T0Bg==",
      "hash": "grF6yVDDZS1ERkDGOYszWowbmFdaHQ1WnK0Sdh/Hqp8="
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
      "iterations": 100000,
      "sel": "uMirNq++B6/4GoS8Aw4m7g==",
      "hash": "LTHUlERD4ML52/pmornfKlH2Aig4weB2jZDi9Iup4/0="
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
      "iterations": 100000,
      "sel": "wPT0pXAgFSUvXVx5Rq9nyw==",
      "hash": "SqCRThhOp9clZRnWBaQdK3cMCgu/7BQLpWXyW5yjMh0="
    }
  }
];
