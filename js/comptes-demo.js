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
      "sel": "tPsatXGYotEbrHPzyvHSiw==",
      "hash": "mLcOzcDsoCk2BSQLERjzP5pTGLwVWGg286gXMyutoPs="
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
      "sel": "dihVP1sE3nfNtKWTAvOGvw==",
      "hash": "ZOiGmXlNaSwDOk9RF10zQdIE7VyrNb7btmrIdWRbHlg="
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
      "sel": "evE2eacBibWmkx+LaW6fEA==",
      "hash": "GZK5tpkXFrr8nmlmIMDuSY+VPlgGHc1g+503LPOcivM="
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
      "sel": "NH8Bg44h4ZlGb7nkcUqAfA==",
      "hash": "suTE2YHoIZtI1FZM+nCc4W6w2Bg1q0IyJzXliVGq+YY="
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
      "sel": "e2+M+cgvx5gNwCrC8pvlNw==",
      "hash": "aAwN0G1PnxHTdwiuWPDhU+m4dcojeyjWlH5iJE2FN14="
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
      "sel": "jqSyUmWrT6M+HoZtnGEq+w==",
      "hash": "LORG3mIVVEtifxShKvENIPEICNKawDA4zn658GTLCcs="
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
      "sel": "Dv0xxSuRSg75ECaFCl67Pg==",
      "hash": "m1YGj7s1+ZL+GXGdeu6dPgh2OPkClOL1nqPWVKmk/Gc="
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
      "sel": "GoosZoVb8J1lML9D7dDQfQ==",
      "hash": "DXMogSk2sWbS4vxqwM9/DnnWari+nvtdJxPWe3+JipI="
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
      "sel": "DrhpOj8VKo/cT9x32MKdPg==",
      "hash": "8uLYBI7D1zEtFJkAwQ7SAufx3W+NpAVONUBpDMW7f3E="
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
      "sel": "byhsjIGHPB7Qah+vQT1dKg==",
      "hash": "Cc17JshbSkpjXVPWDPRq9Tp9uRzLv8M6fwRQ+uxYc2g="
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
      "sel": "DLPXm15OJzVPFi/YIJFziw==",
      "hash": "n0k3JGgMM4ZSK2kn5PnjuxJ32eO+0t6bGn7IoehtBhs="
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
      "sel": "r6ctYq2ETlep8Z51yJfAtA==",
      "hash": "0egZQIRpuOj22BFRxJ3H7E0fK/HNrpqq/FtbuLGBxxg="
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
      "sel": "lOjaK0GzXH+IF6sIq3WYjg==",
      "hash": "Niq8eZEPyzwt9wHe+m1kOPd9As1CC8e/t6T/XRsciq8="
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
      "sel": "psNa3PRIKFpbzDiJPkMJmg==",
      "hash": "d1yOPDzaIJmiZI8XAbK/2ik1BygCly5bK62u4sypYAQ="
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
      "sel": "m2u3yrCVSGfckdNvxtvWnA==",
      "hash": "/ingjZZvH81SaZjEDjW80ChAShir332kSVLcSLJMVEU="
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
      "sel": "tiwNuCSgEPDZG11Z/Q9dPg==",
      "hash": "hljtVIhf9+FONPC+YvhqF5mFKkRDAiX8/ai6rKhMoiQ="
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
      "sel": "EKnlRcG0Wk+WLi/ZvAgEvQ==",
      "hash": "VK3ZLLQqQJvwOj4X9ctYnHM33vQ+vjh7A+uGlWPwFzA="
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
      "sel": "S5N4XUW6tDNKlkj0r1RT1w==",
      "hash": "+R0cLEh/VErE0/MNzKqsOnwzbdDv74+sCGk0JH9+Ztg="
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
      "sel": "E44ZPlbnDOTZnIW0SYauIA==",
      "hash": "3OQDpPCnNHAXT6DTbOfk9ycmMEP+zcXH4wnVFxSwQ80="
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
      "sel": "8wBr1pJiupIzGpFL/M67ig==",
      "hash": "jYsKupEoq7B9uoZkSiJo8bitcmLE8ZRmlmqVfybelyc="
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
      "sel": "pXp+uPpnYA0EE3t5s3bfSg==",
      "hash": "QtM71Gl9PkFAoNgOVMd50/dxvQ7753m5KzoqAFMVZSE="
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
      "sel": "18/uUwQ+B+N2o9chOYj4cg==",
      "hash": "nnpg4+osKIbEZcCCsWF+7ga6H90e2nmgAVEgMqL9Hyw="
    }
  }
];
