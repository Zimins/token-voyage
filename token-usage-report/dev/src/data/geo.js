// 시간대 → "우리 집" 도시: 지구본에서 원점(구의 꼭대기)에 놓을 자리. 시간대는 화면 안에서만 읽고 밖으로 내보내지 않는다 (SPEC §3.5).
// 자료: IANA tz database 2026f 의 zone.tab (퍼블릭 도메인). 시간대마다 그 시간대를 대표하는 도시의 좌표와 나라가 있다. 좌표는 0.01° 로 반올림했다.
//   옛 이름(Asia/Calcutta · Asia/Saigon …)은 같은 데이터베이스의 링크 표에서 왔다. 브라우저(ICU)는 지금도 옛 이름을 돌려주는 일이 있다.
//   시간대가 병합되어 링크가 다른 나라를 가리키게 된 곳(Africa/Asmera, Iceland …)은 원래 나라의 시간대로 바로잡았다.
// 모양: ZONES['Area/City'] = { city, lat, lon, countryCode, source } · homeFor(timeZone, langCode) → { zone, …ZONES[zone], guessed }
// 위치는 어림이다: 같은 시간대 안 어디에 있든 대표 도시가 나온다. 그래서 화면에는 도시 이름을 내걸지 않는다 (scene/earth.js).
const SOURCE = 'IANA tz database 2026f, zone.tab (public domain)';

// 지역마다 '이름,위도,경도,나라' 를 ';' 로 이었다. 시간대 이름 = '지역/이름'.
const TABLE = {
  Africa:
    'Abidjan,5.32,-4.03,CI;Accra,5.55,-0.22,GH;Addis_Ababa,9.03,38.7,ET;Algiers,36.78,3.05,DZ;Asmara,15.33,38.88,ER;Bamako,12.65,-8,ML;Bangui,4.37,18.58,CF;' +
    'Banjul,13.47,-16.65,GM;Bissau,11.85,-15.58,GW;Blantyre,-15.78,35,MW;Brazzaville,-4.27,15.28,CG;Bujumbura,-3.38,29.37,BI;Cairo,30.05,31.25,EG;' +
    'Casablanca,33.65,-7.58,MA;Ceuta,35.88,-5.32,ES;Conakry,9.52,-13.72,GN;Dakar,14.67,-17.43,SN;Dar_es_Salaam,-6.8,39.28,TZ;Djibouti,11.6,43.15,DJ;' +
    'Douala,4.05,9.7,CM;El_Aaiun,27.15,-13.2,EH;Freetown,8.5,-13.25,SL;Gaborone,-24.65,25.92,BW;Harare,-17.83,31.05,ZW;Johannesburg,-26.25,28,ZA;' +
    'Juba,4.85,31.62,SS;Kampala,0.32,32.42,UG;Khartoum,15.6,32.53,SD;Kigali,-1.95,30.07,RW;Kinshasa,-4.3,15.3,CD;Lagos,6.45,3.4,NG;Libreville,0.38,9.45,GA;' +
    'Lome,6.13,1.22,TG;Luanda,-8.8,13.23,AO;Lubumbashi,-11.67,27.47,CD;Lusaka,-15.42,28.28,ZM;Malabo,3.75,8.78,GQ;Maputo,-25.97,32.58,MZ;' +
    'Maseru,-29.47,27.5,LS;Mbabane,-26.3,31.1,SZ;Mogadishu,2.07,45.37,SO;Monrovia,6.3,-10.78,LR;Nairobi,-1.28,36.82,KE;Ndjamena,12.12,15.05,TD;' +
    'Niamey,13.52,2.12,NE;Nouakchott,18.1,-15.95,MR;Ouagadougou,12.37,-1.52,BF;Porto-Novo,6.48,2.62,BJ;Sao_Tome,0.33,6.73,ST;Tripoli,32.9,13.18,LY;' +
    'Tunis,36.8,10.18,TN;Windhoek,-22.57,17.1,NA',
  America:
    'Adak,51.88,-176.66,US;Anchorage,61.22,-149.9,US;Anguilla,18.2,-63.07,AI;Antigua,17.05,-61.8,AG;Araguaina,-7.2,-48.2,BR;' +
    'Argentina/Buenos_Aires,-34.6,-58.45,AR;Argentina/Catamarca,-28.47,-65.78,AR;Argentina/Cordoba,-31.4,-64.18,AR;Argentina/Jujuy,-24.18,-65.3,AR;' +
    'Argentina/La_Rioja,-29.43,-66.85,AR;Argentina/Mendoza,-32.88,-68.82,AR;Argentina/Rio_Gallegos,-51.63,-69.22,AR;Argentina/Salta,-24.78,-65.42,AR;' +
    'Argentina/San_Juan,-31.53,-68.52,AR;Argentina/San_Luis,-33.32,-66.35,AR;Argentina/Tucuman,-26.82,-65.22,AR;Argentina/Ushuaia,-54.8,-68.3,AR;' +
    'Aruba,12.5,-69.97,AW;Asuncion,-25.27,-57.67,PY;Atikokan,48.76,-91.62,CA;Bahia,-12.98,-38.52,BR;Bahia_Banderas,20.8,-105.25,MX;Barbados,13.1,-59.62,BB;' +
    'Belem,-1.45,-48.48,BR;Belize,17.5,-88.2,BZ;Blanc-Sablon,51.42,-57.12,CA;Boa_Vista,2.82,-60.67,BR;Bogota,4.6,-74.08,CO;Boise,43.61,-116.2,US;' +
    'Cambridge_Bay,69.11,-105.05,CA;Campo_Grande,-20.45,-54.62,BR;Cancun,21.08,-86.77,MX;Caracas,10.5,-66.93,VE;Cayenne,4.93,-52.33,GF;' +
    'Cayman,19.3,-81.38,KY;Chicago,41.85,-87.65,US;Chihuahua,28.63,-106.08,MX;Ciudad_Juarez,31.73,-106.48,MX;Costa_Rica,9.93,-84.08,CR;' +
    'Coyhaique,-45.57,-72.07,CL;Creston,49.1,-116.52,CA;Cuiaba,-15.58,-56.08,BR;Curacao,12.18,-69,CW;Danmarkshavn,76.77,-18.67,GL;Dawson,64.07,-139.42,CA;' +
    'Dawson_Creek,55.77,-120.23,CA;Denver,39.74,-104.98,US;Detroit,42.33,-83.05,US;Dominica,15.3,-61.4,DM;Edmonton,53.55,-113.47,CA;' +
    'Eirunepe,-6.67,-69.87,BR;El_Salvador,13.7,-89.2,SV;Fort_Nelson,58.8,-122.7,CA;Fortaleza,-3.72,-38.5,BR;Glace_Bay,46.2,-59.95,CA;' +
    'Goose_Bay,53.33,-60.42,CA;Grand_Turk,21.47,-71.13,TC;Grenada,12.05,-61.75,GD;Guadeloupe,16.23,-61.53,GP;Guatemala,14.63,-90.52,GT;' +
    'Guayaquil,-2.17,-79.83,EC;Guyana,6.8,-58.17,GY;Halifax,44.65,-63.6,CA;Havana,23.13,-82.37,CU;Hermosillo,29.07,-110.97,MX;' +
    'Indiana/Indianapolis,39.77,-86.16,US;Indiana/Knox,41.3,-86.62,US;Indiana/Marengo,38.38,-86.34,US;Indiana/Petersburg,38.49,-87.28,US;' +
    'Indiana/Tell_City,37.95,-86.76,US;Indiana/Vevay,38.75,-85.07,US;Indiana/Vincennes,38.68,-87.53,US;Indiana/Winamac,41.05,-86.6,US;' +
    'Inuvik,68.35,-133.72,CA;Iqaluit,63.73,-68.47,CA;Jamaica,17.97,-76.79,JM;Juneau,58.3,-134.42,US;Kentucky/Louisville,38.25,-85.76,US;' +
    'Kentucky/Monticello,36.83,-84.85,US;Kralendijk,12.15,-68.28,BQ;La_Paz,-16.5,-68.15,BO;Lima,-12.05,-77.05,PE;Los_Angeles,34.05,-118.24,US;' +
    'Lower_Princes,18.05,-63.05,SX;Maceio,-9.67,-35.72,BR;Managua,12.15,-86.28,NI;Manaus,-3.13,-60.02,BR;Marigot,18.07,-63.08,MF;Martinique,14.6,-61.08,MQ;' +
    'Matamoros,25.83,-97.5,MX;Mazatlan,23.22,-106.42,MX;Menominee,45.11,-87.61,US;Merida,20.97,-89.62,MX;Metlakatla,55.13,-131.58,US;' +
    'Mexico_City,19.4,-99.15,MX;Miquelon,47.05,-56.33,PM;Moncton,46.1,-64.78,CA;Monterrey,25.67,-100.32,MX;Montevideo,-34.91,-56.21,UY;' +
    'Montserrat,16.72,-62.22,MS;Nassau,25.08,-77.35,BS;New_York,40.71,-74.01,US;Nome,64.5,-165.41,US;Noronha,-3.85,-32.42,BR;' +
    'North_Dakota/Beulah,47.26,-101.78,US;North_Dakota/Center,47.12,-101.3,US;North_Dakota/New_Salem,46.85,-101.41,US;Nuuk,64.18,-51.73,GL;' +
    'Ojinaga,29.57,-104.42,MX;Panama,8.97,-79.53,PA;Paramaribo,5.83,-55.17,SR;Phoenix,33.45,-112.07,US;Port-au-Prince,18.53,-72.33,HT;' +
    'Port_of_Spain,10.65,-61.52,TT;Porto_Velho,-8.77,-63.9,BR;Puerto_Rico,18.47,-66.11,PR;Punta_Arenas,-53.15,-70.92,CL;Rankin_Inlet,62.82,-92.08,CA;' +
    'Recife,-8.05,-34.9,BR;Regina,50.4,-104.65,CA;Resolute,74.7,-94.83,CA;Rio_Branco,-9.97,-67.8,BR;Santarem,-2.43,-54.87,BR;Santiago,-33.45,-70.67,CL;' +
    'Santo_Domingo,18.47,-69.9,DO;Sao_Paulo,-23.53,-46.62,BR;Scoresbysund,70.48,-21.97,GL;Sitka,57.18,-135.3,US;St_Barthelemy,17.88,-62.85,BL;' +
    'St_Johns,47.57,-52.72,CA;St_Kitts,17.3,-62.72,KN;St_Lucia,14.02,-61,LC;St_Thomas,18.35,-64.93,VI;St_Vincent,13.15,-61.23,VC;' +
    'Swift_Current,50.28,-107.83,CA;Tegucigalpa,14.1,-87.22,HN;Thule,76.57,-68.78,GL;Tijuana,32.53,-117.02,MX;Toronto,43.65,-79.38,CA;' +
    'Tortola,18.45,-64.62,VG;Vancouver,49.27,-123.12,CA;Whitehorse,60.72,-135.05,CA;Winnipeg,49.88,-97.15,CA;Yakutat,59.55,-139.73,US',
  Antarctica:
    'Casey,-66.28,110.52,AQ;Davis,-68.58,77.97,AQ;DumontDUrville,-66.67,140.02,AQ;Macquarie,-54.5,158.95,AU;Mawson,-67.6,62.88,AQ;McMurdo,-77.83,166.6,AQ;' +
    'Palmer,-64.8,-64.1,AQ;Rothera,-67.57,-68.13,AQ;Syowa,-69.01,39.59,AQ;Troll,-72.01,2.53,AQ;Vostok,-78.4,106.9,AQ',
  Arctic:
    'Longyearbyen,78,16,SJ',
  Asia:
    'Aden,12.75,45.2,YE;Almaty,43.25,76.95,KZ;Amman,31.95,35.93,JO;Anadyr,64.75,177.48,RU;Aqtau,44.52,50.27,KZ;Aqtobe,50.28,57.17,KZ;' +
    'Ashgabat,37.95,58.38,TM;Atyrau,47.12,51.93,KZ;Baghdad,33.35,44.42,IQ;Bahrain,26.38,50.58,BH;Baku,40.38,49.85,AZ;Bangkok,13.75,100.52,TH;' +
    'Barnaul,53.37,83.75,RU;Beirut,33.88,35.5,LB;Bishkek,42.9,74.6,KG;Brunei,4.93,114.92,BN;Chita,52.05,113.47,RU;Colombo,6.93,79.85,LK;' +
    'Damascus,33.5,36.3,SY;Dhaka,23.72,90.42,BD;Dili,-8.55,125.58,TL;Dubai,25.3,55.3,AE;Dushanbe,38.58,68.8,TJ;Famagusta,35.12,33.95,CY;Gaza,31.5,34.47,PS;' +
    'Hebron,31.53,35.1,PS;Ho_Chi_Minh,10.75,106.67,VN;Hong_Kong,22.28,114.15,HK;Hovd,48.02,91.65,MN;Irkutsk,52.27,104.33,RU;Jakarta,-6.17,106.8,ID;' +
    'Jayapura,-2.53,140.7,ID;Jerusalem,31.78,35.22,IL;Kabul,34.52,69.2,AF;Kamchatka,53.02,158.65,RU;Karachi,24.87,67.05,PK;Kathmandu,27.72,85.32,NP;' +
    'Khandyga,62.66,135.55,RU;Kolkata,22.53,88.37,IN;Krasnoyarsk,56.02,92.83,RU;Kuala_Lumpur,3.17,101.7,MY;Kuching,1.55,110.33,MY;Kuwait,29.33,47.98,KW;' +
    'Macau,22.2,113.54,MO;Magadan,59.57,150.8,RU;Makassar,-5.12,119.4,ID;Manila,14.59,120.97,PH;Muscat,23.6,58.58,OM;Nicosia,35.17,33.37,CY;' +
    'Novokuznetsk,53.75,87.12,RU;Novosibirsk,55.03,82.92,RU;Omsk,55,73.4,RU;Oral,51.22,51.35,KZ;Phnom_Penh,11.55,104.92,KH;Pontianak,-0.03,109.33,ID;' +
    'Pyongyang,39.02,125.75,KP;Qatar,25.28,51.53,QA;Qostanay,53.2,63.62,KZ;Qyzylorda,44.8,65.47,KZ;Riyadh,24.63,46.72,SA;Sakhalin,46.97,142.7,RU;' +
    'Samarkand,39.67,66.8,UZ;Seoul,37.55,126.97,KR;Shanghai,31.23,121.47,CN;Singapore,1.28,103.85,SG;Srednekolymsk,67.47,153.72,RU;Taipei,25.05,121.5,TW;' +
    'Tashkent,41.33,69.3,UZ;Tbilisi,41.72,44.82,GE;Tehran,35.67,51.43,IR;Thimphu,27.47,89.65,BT;Tokyo,35.65,139.74,JP;Tomsk,56.5,84.97,RU;' +
    'Ulaanbaatar,47.92,106.88,MN;Urumqi,43.8,87.58,CN;Ust-Nera,64.56,143.23,RU;Vientiane,17.97,102.6,LA;Vladivostok,43.17,131.93,RU;Yakutsk,62,129.67,RU;' +
    'Yangon,16.78,96.17,MM;Yekaterinburg,56.85,60.6,RU;Yerevan,40.18,44.5,AM',
  Atlantic:
    'Azores,37.73,-25.67,PT;Bermuda,32.28,-64.77,BM;Canary,28.1,-15.4,ES;Cape_Verde,14.92,-23.52,CV;Faroe,62.02,-6.77,FO;Madeira,32.63,-16.9,PT;' +
    'Reykjavik,64.15,-21.85,IS;South_Georgia,-54.27,-36.53,GS;St_Helena,-15.92,-5.7,SH;Stanley,-51.7,-57.85,FK',
  Australia:
    'Adelaide,-34.92,138.58,AU;Brisbane,-27.47,153.03,AU;Broken_Hill,-31.95,141.45,AU;Darwin,-12.47,130.83,AU;Eucla,-31.72,128.87,AU;' +
    'Hobart,-42.88,147.32,AU;Lindeman,-20.27,149,AU;Lord_Howe,-31.55,159.08,AU;Melbourne,-37.82,144.97,AU;Perth,-31.95,115.85,AU;Sydney,-33.87,151.22,AU',
  Europe:
    'Amsterdam,52.37,4.9,NL;Andorra,42.5,1.52,AD;Astrakhan,46.35,48.05,RU;Athens,37.97,23.72,GR;Belgrade,44.83,20.5,RS;Berlin,52.5,13.37,DE;' +
    'Bratislava,48.15,17.12,SK;Brussels,50.83,4.33,BE;Bucharest,44.43,26.1,RO;Budapest,47.5,19.08,HU;Busingen,47.7,8.68,DE;Chisinau,47,28.83,MD;' +
    'Copenhagen,55.67,12.58,DK;Dublin,53.33,-6.25,IE;Gibraltar,36.13,-5.35,GI;Guernsey,49.45,-2.54,GG;Helsinki,60.17,24.97,FI;Isle_of_Man,54.15,-4.47,IM;' +
    'Istanbul,41.02,28.97,TR;Jersey,49.18,-2.11,JE;Kaliningrad,54.72,20.5,RU;Kirov,58.6,49.65,RU;Kyiv,50.43,30.52,UA;Lisbon,38.72,-9.13,PT;' +
    'Ljubljana,46.05,14.52,SI;London,51.51,-0.13,GB;Luxembourg,49.6,6.15,LU;Madrid,40.4,-3.68,ES;Malta,35.9,14.52,MT;Mariehamn,60.1,19.95,AX;' +
    'Minsk,53.9,27.57,BY;Monaco,43.7,7.38,MC;Moscow,55.76,37.62,RU;Oslo,59.92,10.75,NO;Paris,48.87,2.33,FR;Podgorica,42.43,19.27,ME;Prague,50.08,14.43,CZ;' +
    'Riga,56.95,24.1,LV;Rome,41.9,12.48,IT;Samara,53.2,50.15,RU;San_Marino,43.92,12.47,SM;Sarajevo,43.87,18.42,BA;Saratov,51.57,46.03,RU;' +
    'Simferopol,44.95,34.1,UA;Skopje,41.98,21.43,MK;Sofia,42.68,23.32,BG;Stockholm,59.33,18.05,SE;Tallinn,59.42,24.75,EE;Tirane,41.33,19.83,AL;' +
    'Ulyanovsk,54.33,48.4,RU;Vaduz,47.15,9.52,LI;Vatican,41.9,12.45,VA;Vienna,48.22,16.33,AT;Vilnius,54.68,25.32,LT;Volgograd,48.73,44.42,RU;' +
    'Warsaw,52.25,21,PL;Zagreb,45.8,15.97,HR;Zurich,47.38,8.53,CH',
  Indian:
    'Antananarivo,-18.92,47.52,MG;Chagos,-7.33,72.42,IO;Christmas,-10.42,105.72,CX;Cocos,-12.17,96.92,CC;Comoro,-11.68,43.27,KM;Kerguelen,-49.35,70.22,TF;' +
    'Mahe,-4.67,55.47,SC;Maldives,4.17,73.5,MV;Mauritius,-20.17,57.5,MU;Mayotte,-12.78,45.23,YT;Reunion,-20.87,55.47,RE',
  Pacific:
    'Apia,-13.83,-171.73,WS;Auckland,-36.87,174.77,NZ;Bougainville,-6.22,155.57,PG;Chatham,-43.95,-176.55,NZ;Chuuk,7.42,151.78,FM;Easter,-27.15,-109.43,CL;' +
    'Efate,-17.67,168.42,VU;Fakaofo,-9.37,-171.23,TK;Fiji,-18.13,178.42,FJ;Funafuti,-8.52,179.22,TV;Galapagos,-0.9,-89.6,EC;Gambier,-23.13,-134.95,PF;' +
    'Guadalcanal,-9.53,160.2,SB;Guam,13.47,144.75,GU;Honolulu,21.31,-157.86,US;Kanton,-2.78,-171.72,KI;Kiritimati,1.87,-157.33,KI;Kosrae,5.32,162.98,FM;' +
    'Kwajalein,9.08,167.33,MH;Majuro,7.15,171.2,MH;Marquesas,-9,-139.5,PF;Midway,28.22,-177.37,UM;Nauru,-0.52,166.92,NR;Niue,-19.02,-169.92,NU;' +
    'Norfolk,-29.05,167.97,NF;Noumea,-22.27,166.45,NC;Pago_Pago,-14.27,-170.7,AS;Palau,7.33,134.48,PW;Pitcairn,-25.07,-130.08,PN;Pohnpei,6.97,158.22,FM;' +
    'Port_Moresby,-9.5,147.17,PG;Rarotonga,-21.23,-159.77,CK;Saipan,15.2,145.75,MP;Tahiti,-17.53,-149.57,PF;Tarawa,1.42,173,KI;Tongatapu,-21.13,-175.2,TO;' +
    'Wake,19.28,166.62,UM;Wallis,-13.3,-176.17,WF',
};

// '옛 이름>지금 이름'. 위치가 없는 이름(UTC, Etc/…, CET 같은 약자)은 없다: 그때는 언어의 기본 도시를 쓴다.
const ALIASES =
  'Africa/Asmera>Africa/Asmara;Africa/Timbuktu>Africa/Bamako;America/Argentina/ComodRivadavia>America/Argentina/Catamarca;America/Atka>America/Adak;' +
  'America/Buenos_Aires>America/Argentina/Buenos_Aires;America/Catamarca>America/Argentina/Catamarca;America/Coral_Harbour>America/Atikokan;' +
  'America/Cordoba>America/Argentina/Cordoba;America/Ensenada>America/Tijuana;America/Fort_Wayne>America/Indiana/Indianapolis;' +
  'America/Godthab>America/Nuuk;America/Indianapolis>America/Indiana/Indianapolis;America/Jujuy>America/Argentina/Jujuy;' +
  'America/Knox_IN>America/Indiana/Knox;America/Louisville>America/Kentucky/Louisville;America/Mendoza>America/Argentina/Mendoza;' +
  'America/Montreal>America/Toronto;America/Nipigon>America/Toronto;America/Pangnirtung>America/Iqaluit;America/Porto_Acre>America/Rio_Branco;' +
  'America/Rainy_River>America/Winnipeg;America/Rosario>America/Argentina/Cordoba;America/Santa_Isabel>America/Tijuana;America/Shiprock>America/Denver;' +
  'America/Thunder_Bay>America/Toronto;America/Virgin>America/St_Thomas;America/Yellowknife>America/Edmonton;Antarctica/South_Pole>Antarctica/McMurdo;' +
  'Asia/Ashkhabad>Asia/Ashgabat;Asia/Calcutta>Asia/Kolkata;Asia/Choibalsan>Asia/Ulaanbaatar;Asia/Chongqing>Asia/Shanghai;Asia/Chungking>Asia/Shanghai;' +
  'Asia/Dacca>Asia/Dhaka;Asia/Harbin>Asia/Shanghai;Asia/Istanbul>Europe/Istanbul;Asia/Kashgar>Asia/Urumqi;Asia/Katmandu>Asia/Kathmandu;' +
  'Asia/Macao>Asia/Macau;Asia/Rangoon>Asia/Yangon;Asia/Saigon>Asia/Ho_Chi_Minh;Asia/Tel_Aviv>Asia/Jerusalem;Asia/Thimbu>Asia/Thimphu;' +
  'Asia/Ujung_Pandang>Asia/Makassar;Asia/Ulan_Bator>Asia/Ulaanbaatar;Atlantic/Faeroe>Atlantic/Faroe;Atlantic/Jan_Mayen>Arctic/Longyearbyen;' +
  'Australia/ACT>Australia/Sydney;Australia/Canberra>Australia/Sydney;Australia/Currie>Australia/Hobart;Australia/LHI>Australia/Lord_Howe;' +
  'Australia/NSW>Australia/Sydney;Australia/North>Australia/Darwin;Australia/Queensland>Australia/Brisbane;Australia/South>Australia/Adelaide;' +
  'Australia/Tasmania>Australia/Hobart;Australia/Victoria>Australia/Melbourne;Australia/West>Australia/Perth;Australia/Yancowinna>Australia/Broken_Hill;' +
  'Brazil/Acre>America/Rio_Branco;Brazil/DeNoronha>America/Noronha;Brazil/East>America/Sao_Paulo;Brazil/West>America/Manaus;' +
  'Canada/Atlantic>America/Halifax;Canada/Central>America/Winnipeg;Canada/Eastern>America/Toronto;Canada/Mountain>America/Edmonton;' +
  'Canada/Newfoundland>America/St_Johns;Canada/Pacific>America/Vancouver;Canada/Saskatchewan>America/Regina;Canada/Yukon>America/Whitehorse;' +
  'Chile/Continental>America/Santiago;Chile/EasterIsland>Pacific/Easter;Cuba>America/Havana;Egypt>Africa/Cairo;Eire>Europe/Dublin;' +
  'Europe/Belfast>Europe/London;Europe/Kiev>Europe/Kyiv;Europe/Nicosia>Asia/Nicosia;Europe/Tiraspol>Europe/Chisinau;Europe/Uzhgorod>Europe/Kyiv;' +
  'Europe/Zaporozhye>Europe/Kyiv;GB>Europe/London;GB-Eire>Europe/London;Hongkong>Asia/Hong_Kong;Iceland>Atlantic/Reykjavik;Iran>Asia/Tehran;' +
  'Israel>Asia/Jerusalem;Jamaica>America/Jamaica;Japan>Asia/Tokyo;Kwajalein>Pacific/Kwajalein;Libya>Africa/Tripoli;Mexico/BajaNorte>America/Tijuana;' +
  'Mexico/BajaSur>America/Mazatlan;Mexico/General>America/Mexico_City;NZ>Pacific/Auckland;NZ-CHAT>Pacific/Chatham;Navajo>America/Denver;PRC>Asia/Shanghai;' +
  'Pacific/Enderbury>Pacific/Kanton;Pacific/Johnston>Pacific/Honolulu;Pacific/Ponape>Pacific/Pohnpei;Pacific/Samoa>Pacific/Pago_Pago;' +
  'Pacific/Truk>Pacific/Chuuk;Pacific/Yap>Pacific/Chuuk;Poland>Europe/Warsaw;Portugal>Europe/Lisbon;ROC>Asia/Taipei;ROK>Asia/Seoul;' +
  'Singapore>Asia/Singapore;Turkey>Europe/Istanbul;US/Alaska>America/Anchorage;US/Aleutian>America/Adak;US/Arizona>America/Phoenix;' +
  'US/Central>America/Chicago;US/East-Indiana>America/Indiana/Indianapolis;US/Eastern>America/New_York;US/Hawaii>Pacific/Honolulu;' +
  'US/Indiana-Starke>America/Indiana/Knox;US/Michigan>America/Detroit;US/Mountain>America/Denver;US/Pacific>America/Los_Angeles;' +
  'US/Samoa>Pacific/Pago_Pago;W-SU>Europe/Moscow';

// 도시 이름은 시간대 이름의 마지막 마디에서 만든다('_' → 빈칸). 그것과 다른 곳만 적는다.
const CITY_NAMES = { 'America/Bogota': 'Bogotá', 'America/Sao_Paulo': 'São Paulo', 'Asia/Ho_Chi_Minh': 'Ho Chi Minh City' };

export const ZONES = {};
const HYPHENATED = {}; // 이름에 '-' 가 든 시간대(Port-au-Prince 등): ZONES 의 이름 규칙(영문자 · '_' · '/')에 맞지 않아 따로 둔다
for (const [area, text] of Object.entries(TABLE)) {
  for (const item of text.split(';')) {
    const [name, lat, lon, countryCode] = item.split(','), zone = `${area}/${name}`;
    const city = CITY_NAMES[zone] ?? name.slice(name.lastIndexOf('/') + 1).replaceAll('_', ' ');
    (name.includes('-') ? HYPHENATED : ZONES)[zone] = { city, lat: Number(lat), lon: Number(lon), countryCode, source: SOURCE };
  }
}
// 인도는 시간대가 하나이고 그 대표 도시(콜카타)는 동쪽 끝에 있다. 수도권을 쓴다 (data/ladder.js 의 인도 구간도 델리에서 떠난다).
ZONES['Asia/Kolkata'] = { city: 'Delhi', lat: 28.61, lon: 77.21, countryCode: 'IN', source: `${SOURCE}; New Delhi 28.61° N, 77.21° E` };

// 옛 이름 → 지금 이름
export const ZONE_ALIASES = Object.fromEntries(ALIASES.split(';').map((pair) => pair.split('>')));

// 시간대를 모를 때 언어로 고르는 기본 도시
export const LANG_DEFAULT_ZONE = {
  ko: 'Asia/Seoul', en: 'America/New_York', ja: 'Asia/Tokyo', 'zh-Hans': 'Asia/Shanghai', 'zh-Hant': 'Asia/Taipei',
  es: 'Europe/Madrid', fr: 'Europe/Paris', de: 'Europe/Berlin', 'pt-BR': 'America/Sao_Paulo', ru: 'Europe/Moscow',
  vi: 'Asia/Ho_Chi_Minh', id: 'Asia/Jakarta', hi: 'Asia/Kolkata', ar: 'Africa/Cairo',
};

const own = (table, key) => (typeof key === 'string' && Object.hasOwn(table, key) ? table[key] : null);
// 시간대(없으면 언어)로 "우리 집" 도시를 고른다. guessed = 시간대가 표에 없어 언어의 기본 도시를 썼는지.
export function homeFor(timeZone, langCode = 'en') {
  const zone = own(ZONE_ALIASES, timeZone) ?? timeZone;
  const found = own(ZONES, zone) ?? own(HYPHENATED, zone);
  if (found) return { zone, ...found, guessed: false };
  const fallback = own(LANG_DEFAULT_ZONE, langCode) ?? LANG_DEFAULT_ZONE.en;
  return { zone: fallback, ...ZONES[fallback], guessed: true };
}
