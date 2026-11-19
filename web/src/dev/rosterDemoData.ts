import type { ElementParam, PathParam, RoleParam } from '@/lib/rosterSearch';
import type { GridCharacter } from '@/pages/profile/rosterGridModel';

/*
 * Dev only (S14.5b3): the 83 characters of data/seed/characters.json as the roster grid's fixture reads them (name;
 * shown name; rarity; element; path; role; archetypes; the UploadThing file id of the portrait). Copied by hand from
 * the seed on 2026-11-18; the fixture needs no connection. Portraits load from the image host unless it is blocked
 * (browser checks block `*.ufs.sh`; the card then shows its neutral box).
 */

const IMAGE_HOST = 'https://zmvtaeh9bl.ufs.sh/f/';

const ROWS = [
    'acheron;Acheron;5;lightning;nihility;dps;Debuff,Ultimate DMG;SLmv6eLWwLJmy0SD4Bx0IkdESXzc2H3gZ1spCA9DTWBmMito',
    'aglaea;Aglaea;5;lightning;remembrance;dps;Summon,Energy,Basic ATK DMG;SLmv6eLWwLJm5lExNpedYHdGFs9jtel6ZUbgXJT7Ck2aMP8I',
    'anaxa;Anaxa;5;wind;erudition;dps;Skill DMG;SLmv6eLWwLJm8p2cCEMZGWgIvhCcYsLe2EKx01HAynVB7TRz',
    'archer;Archer;5;quantum;hunt;dps;Skill Points,Skill DMG;SLmv6eLWwLJmIyf9fNQmYPnrNbvzRxWKTSisoFtAw8f62adE',
    'argenti;Argenti;5;physical;erudition;dps;Energy,Ultimate DMG;SLmv6eLWwLJm9xTIQ56ADHJsBgSXdMw6eqfthPkUVLNWiIQ1',
    'arlan;Arlan;4;lightning;destruction;dps;;SLmv6eLWwLJmzFNFDQy2qswvoUEVZajknbdXDJQl8TS1KhLg',
    'asta;Asta;4;fire;harmony;support;;SLmv6eLWwLJmZSbr74FIRJrdIn25bFCj06vyTEpV7QAMhzBx',
    'aventurine;Aventurine;5;imaginary;preservation;sustain;Debuff,FuA;SLmv6eLWwLJmgTiz2I7cFbBJ0WiDyRr2wsaI1mzeQ5j8KgfH',
    'bailu;Bailu;5;lightning;abundance;sustain;;SLmv6eLWwLJmm9UPJFLmqFhbaVfE8RYjNWSB3X0P5wZrD7IC',
    'blackswan;Black Swan;5;wind;nihility;dps;DoT,Debuff;SLmv6eLWwLJmr1GasBu92JrCTMBUAevKHop4Qu37iXIRdfys',
    'blade;Blade;5;wind;destruction;dps;Basic ATK DMG,HP Scaling;SLmv6eLWwLJmCAADeLcVO8hluHDc5Lz6QsJwevgdrpf3AoRm',
    'boothill;Boothill;5;physical;hunt;dps;Break;SLmv6eLWwLJmPbO1a1l93FDl2yLjfJ7ZrwmReV8uWqh0UpEX',
    'bronya;Bronya;5;wind;harmony;support;;SLmv6eLWwLJm8LiO86MZGWgIvhCcYsLe2EKx01HAynVB7TRz',
    'castorice;Castorice;5;quantum;remembrance;dps;Summon,HP Scaling;SLmv6eLWwLJmP914pddl93FDl2yLjfJ7ZrwmReV8uWqh0UpE',
    'cerydra;Cerydra;5;wind;harmony;support;Energy,Skill DMG;SLmv6eLWwLJmykVzCox0IkdESXzc2H3gZ1spCA9DTWBmMito',
    'cipher;Cipher;5;quantum;nihility;support;Debuff,FuA;SLmv6eLWwLJmmJf7rtPLmqFhbaVfE8RYjNWSB3X0P5wZrD7I',
    'clara;Clara;5;physical;destruction;dps;FuA;SLmv6eLWwLJmnuRKJweXEi1leGFw5x96qCufVa0DSyzPdo8A',
    'cyrene;Cyrene;5;ice;remembrance;support;Summon,Energy,HP Scaling;SLmv6eLWwLJmRpMZS289fzvV5gYcBk2JTMxS4bU8w6P0tlHK',
    'danheng;Dan heng;4;wind;hunt;dps;;SLmv6eLWwLJmdialKcP8WPciLyjJ4tB092vRZUukbDSnrGao',
    'danhengimbibitorlunae;Imbibitor Lunae;5;imaginary;destruction;dps;Skill Points,Basic ATK DMG;SLmv6eLWwLJmHrxATZgQ5YkANqasmRydMiXcIfJBtDK2b9F1',
    'danhengpermansorterrae;Permansor Terrae;5;physical;preservation;sustain;Summon,FuA;SLmv6eLWwLJmJBQkSAs5B86oJnSiHfbzWIedp4YKuag1Q7mZ',
    'drratio;Dr. Ratio;5;imaginary;hunt;dps;Debuff,FuA;SLmv6eLWwLJmZGt76CIRJrdIn25bFCj06vyTEpV7QAMhzBxt',
    'feixiao;Feixiao;5;wind;hunt;dps;FuA;SLmv6eLWwLJmW8CJ0hmPm04Se8z6h7VGFOXC9DltEUruj3KT',
    'firefly;Firefly;5;fire;destruction;dps;Break;SLmv6eLWwLJmLPv2pibhVXAsiymWvPEd6Tx8znquDR9rMlHp',
    'fuxuan;Fu Xuan;5;quantum;preservation;sustain;;SLmv6eLWwLJmu81qxIEG3LaSKHlTI6DFy2fXxVOZwvgm9bYP',
    'gallagher;Gallagher;4;fire;abundance;sustain;Break,Debuff;SLmv6eLWwLJmTydnKMCdeqVuD9kaG18iCSmnZPB7cKIQ3vL5',
    'gepard;Gepard;5;ice;preservation;sustain;;SLmv6eLWwLJm7Gzdm8EuwONpsIr6fJvY8chTBCFXo2AimLqS',
    'guinaifen;Guinaifen;4;fire;nihility;support;DoT,Debuff;SLmv6eLWwLJmZ1cYu4IRJrdIn25bFCj06vyTEpV7QAMhzBxt',
    'hanya;Hanya;4;physical;harmony;support;Skill Points;SLmv6eLWwLJmJS38vYs5B86oJnSiHfbzWIedp4YKuag1Q7mZ',
    'herta;Herta;4;ice;erudition;dps;FuA;SLmv6eLWwLJmClP2vkcVO8hluHDc5Lz6QsJwevgdrpf3AoRm',
    'himeko;Himeko;5;fire;erudition;dps;Break;SLmv6eLWwLJmpbjfT0gmGiY8n47VLsJ3Ikch9HvfCTtberRa',
    'hook;Hook;4;fire;destruction;dps;Skill DMG;SLmv6eLWwLJmGx28fnhzwZjTnJQ7ARLzNtPp5qVxs4dkU8ha',
    'huohuo;Huohuo;5;wind;abundance;sustain;Energy;SLmv6eLWwLJmzFCAVWy2qswvoUEVZajknbdXDJQl8TS1KhLg',
    'hyacine;Hyacine;5;wind;remembrance;sustain;Summon,HP Scaling;SLmv6eLWwLJm87O6AaMZGWgIvhCcYsLe2EKx01HAynVB7TRz',
    'hysilens;Hysilens;5;physical;nihility;dps;DoT,Debuff;SLmv6eLWwLJmHW1H1yZgQ5YkANqasmRydMiXcIfJBtDK2b9F',
    'jade;Jade;5;quantum;erudition;dps;FuA;SLmv6eLWwLJmfz9GPfh6z2I1lmoXH5cuF8stRxTG9EYZpVLh',
    'jiaoqiu;Jiaoqiu;5;fire;nihility;support;DoT,Debuff;SLmv6eLWwLJmbrHDfxJ0RkK3cdoehTU4l5xut1rbBEgmvWN6',
    'jingyuan;Jing Yuan;5;lightning;erudition;dps;Summon,FuA;SLmv6eLWwLJmbh0xfMJ0RkK3cdoehTU4l5xut1rbBEgmvWN6',
    'jingliu;Jingliu;5;ice;destruction;dps;Skill DMG,HP Scaling;SLmv6eLWwLJmFM84c25Rzihtd25WJujlb7DBL9g6f4xAYaOn',
    'kafka;Kafka;5;lightning;nihility;support;DoT;SLmv6eLWwLJmLu7iZWbhVXAsiymWvPEd6Tx8znquDR9rMlHp',
    'lingsha;Lingsha;5;fire;abundance;sustain;Break,Summon,FuA;SLmv6eLWwLJmpWvZougmGiY8n47VLsJ3Ikch9HvfCTtberRa',
    'luka;Luka;4;physical;nihility;dps;DoT;SLmv6eLWwLJm2osGaX3SAZqfk4pUnvT0wBMrui1Ch6D7dxHR',
    'luocha;Luocha;5;imaginary;abundance;sustain;;SLmv6eLWwLJmd6popxP8WPciLyjJ4tB092vRZUukbDSnrGao',
    'lynx;Lynx;4;quantum;abundance;sustain;;SLmv6eLWwLJmbDiQEQoJ0RkK3cdoehTU4l5xut1rbBEgmvWN',
    'march7th;March 7th;4;ice;preservation;sustain;;SLmv6eLWwLJmgnpUKr7cFbBJ0WiDyRr2wsaI1mzeQ5j8KgfH',
    'march7ththehunt;March 7th The Hunt;4;imaginary;hunt;dps;Break,FuA;SLmv6eLWwLJmZFsluFIRJrdIn25bFCj06vyTEpV7QAMhzBxt',
    'march7thevernight;Evernight;5;ice;remembrance;dps;Summon,HP Scaling;SLmv6eLWwLJmSszVAaWwLJmk0yB1IEfzFu2hoGbYjisKa74p',
    'misha;Misha;4;ice;destruction;dps;Ultimate DMG;SLmv6eLWwLJmZSmgwk3IRJrdIn25bFCj06vyTEpV7QAMhzBx',
    'moze;Moze;4;lightning;hunt;dps;Debuff,FuA;SLmv6eLWwLJmYIIE8lqHstkMRmd3pPDZGEcwzHaQlBxL1bng',
    'mydei;Mydei;5;imaginary;destruction;dps;Skill DMG,HP Scaling;SLmv6eLWwLJmuCZ9WZEG3LaSKHlTI6DFy2fXxVOZwvgm9bYP',
    'natasha;Natasha;4;physical;abundance;sustain;;SLmv6eLWwLJmnkkrq4SeXEi1leGFw5x96qCufVa0DSyzPdo8',
    'pela;Pela;4;ice;nihility;support;Debuff;SLmv6eLWwLJm75BY77uwONpsIr6fJvY8chTBCFXo2AimLqSe',
    'phainon;Phainon;5;physical;destruction;dps;Skill DMG;SLmv6eLWwLJmysrB4ix0IkdESXzc2H3gZ1spCA9DTWBmMito',
    'qingque;Qingque;4;quantum;erudition;dps;Skill Points,Basic ATK DMG;SLmv6eLWwLJmcy4ZyfUkvBRwZFY8NJKCelUa9pDoh1rSTQMz',
    'rappa;Rappa;5;imaginary;erudition;dps;Break;SLmv6eLWwLJmSLvDtwWwLJmk0yB1IEfzFu2hoGbYjisKa74p',
    'robin;Robin;5;physical;harmony;support;FuA;SLmv6eLWwLJmGtopKmzwZjTnJQ7ARLzNtPp5qVxs4dkU8haC',
    'ruanmei;Ruan Mei;5;ice;harmony;support;Break;SLmv6eLWwLJmYkfrGnHstkMRmd3pPDZGEcwzHaQlBxL1bngC',
    'saber;Saber;5;wind;destruction;dps;Energy,Ultimate DMG;SLmv6eLWwLJmEy3uqAiG3yT8GH5eXAIkjJtxnwFLQRfz7aov',
    'sampo;Sampo;4;wind;nihility;dps;DoT,Debuff;SLmv6eLWwLJmShmX7uWwLJmk0yB1IEfzFu2hoGbYjisKa74p',
    'seele;Seele;5;quantum;hunt;dps;Skill DMG;SLmv6eLWwLJmuuID47EG3LaSKHlTI6DFy2fXxVOZwvgm9bYP',
    'serval;Serval;4;lightning;erudition;dps;;SLmv6eLWwLJmTpV3QNCdeqVuD9kaG18iCSmnZPB7cKIQ3vL5',
    'silverwolf;Silver Wolf;5;quantum;nihility;support;Debuff;SLmv6eLWwLJm7sKo64uwONpsIr6fJvY8chTBCFXo2AimLqSe',
    'sparkle;Sparkle;5;quantum;harmony;support;Skill Points;SLmv6eLWwLJmm2rW6rLmqFhbaVfE8RYjNWSB3X0P5wZrD7IC',
    'sunday;Sunday;5;imaginary;harmony;support;Summon,Energy;SLmv6eLWwLJmfgVf9yh6z2I1lmoXH5cuF8stRxTG9EYZpVLh',
    'sushang;Sushang;4;physical;hunt;dps;;SLmv6eLWwLJmm1XNeILmqFhbaVfE8RYjNWSB3X0P5wZrD7IC',
    'thedahlia;The Dahlia;5;fire;nihility;support;Break,Debuff;SLmv6eLWwLJmYIqf8CBHstkMRmd3pPDZGEcwzHaQlBxL1bng',
    'theherta;The Herta;5;ice;erudition;dps;Skill DMG;SLmv6eLWwLJmVPC21M5yCHwopEcB1WsdtURTqMz9fe2SxOJL',
    'tingyun;Tingyun;4;lightning;harmony;support;Energy;SLmv6eLWwLJmwHq631BgaNp72y9WeLQsIitx1o4XFhvGj0KY',
    'tingyunfugue;Fugue;5;fire;nihility;support;Break,Debuff;SLmv6eLWwLJm9Qfhm56ADHJsBgSXdMw6eqfthPkUVLNWiIQ1',
    'topaz;Topaz;5;fire;hunt;dps;Summon,FuA;SLmv6eLWwLJmGxBJG6vzwZjTnJQ7ARLzNtPp5qVxs4dkU8ha',
    'trailblazerdestruction;MC Destruction;5;physical;destruction;dps;;SLmv6eLWwLJmsJyexID7nQIR6O1NifyBTe3WwXUS2GzHxroh',
    'trailblazerharmony;MC Harmony;5;imaginary;harmony;support;Break;SLmv6eLWwLJmZSSczZMIRJrdIn25bFCj06vyTEpV7QAMhzBx',
    'trailblazerpreservation;MC Preservation;5;fire;preservation;sustain;;SLmv6eLWwLJmWTtj5XmPm04Se8z6h7VGFOXC9DltEUruj3KT',
    'trailblazerremembrance;MC Remembrance;5;ice;remembrance;support;Summon,Energy;SLmv6eLWwLJmSsRhXuWwLJmk0yB1IEfzFu2hoGbYjisKa74p',
    'tribbie;Tribbie;5;quantum;harmony;support;Debuff,FuA,HP Scaling;SLmv6eLWwLJmoKDV26XdCvbWHORl9jceqB3Zs7tJVMA04nTI',
    'welt;Welt;5;imaginary;nihility;dps;Debuff,Skill DMG;SLmv6eLWwLJmr1yjhem92JrCTMBUAevKHop4Qu37iXIRdfys',
    'xueyi;Xueyi;4;quantum;destruction;dps;Break;SLmv6eLWwLJm63dj731eyqICBx5cEGwdWNPFgjJkh1las6ob',
    'yanqing;Yanqing;5;ice;hunt;dps;;SLmv6eLWwLJmjEWnINVl45upOxGfUCiBPQFcKsdr3YDSZE20',
    'yukong;Yukong;4;imaginary;harmony;support;;SLmv6eLWwLJm7G2NyrduwONpsIr6fJvY8chTBCFXo2AimLqS',
    'yunli;Yunli;5;physical;destruction;dps;Ultimate DMG,FuA;SLmv6eLWwLJmGv49fuzwZjTnJQ7ARLzNtPp5qVxs4dkU8haC',
    'sparxie;Sparxie;5;fire;elation;dps;Skill Points,Elation,Basic ATK DMG;SLmv6eLWwLJmXPD5CGFnicmFZD8OgdI2f364b1zThpGWBRkY',
    'ashveil;Ashveil;5;lightning;hunt;dps;Debuff,FuA;SLmv6eLWwLJmZntdsRIRJrdIn25bFCj06vyTEpV7QAMhzBxt',
    'yaoguang;Yao Guang;5;physical;elation;support;Elation;SLmv6eLWwLJmX2zukTFnicmFZD8OgdI2f364b1zThpGWBRkY',
] as const;

/** The fixture's characters, by shown name. */
export const DEMO_CHARACTERS: readonly GridCharacter[] = ROWS.map((row) => {
    const [name, displayName, rarity, element, path, role, archetypes, image] = row.split(';') as [
        string,
        string,
        string,
        string,
        string,
        string,
        string,
        string,
    ];
    return {
        name,
        displayName,
        rarity: Number(rarity),
        element: element as ElementParam,
        path: path as PathParam,
        role: role as RoleParam,
        archetypes: archetypes === '' ? [] : archetypes.split(','),
        aliases: [name],
        imageUrl: `${IMAGE_HOST}${image}`,
    };
}).sort((a, b) => a.displayName.localeCompare(b.displayName, 'en'));

/** The archetype filter's options. */
export const DEMO_ARCHETYPES: readonly string[] = [
    ...new Set(DEMO_CHARACTERS.flatMap((c) => c.archetypes)),
].sort((a, b) => a.localeCompare(b, 'en'));
