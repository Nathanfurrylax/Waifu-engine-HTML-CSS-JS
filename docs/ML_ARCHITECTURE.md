# Architecture du moteur de recommandation

Ce document décrit les traitements implémentés dans `server/ml.ts` et `server/engine.ts`.

## 1. Vue générale

```mermaid
flowchart LR
    A[AniList] --> D[Normalisation]
    B[Jikan] --> D
    C[Waifu.pics] --> D
    D --> E[Cache SQLite]
    E --> F[Corpus de personnages]
    F --> G[Modèle corpus]
    H[Actions utilisateur] --> I[Contexte profil]
    I --> J[Préférences synthétiques]
    G --> K[Moteur de score]
    J --> K
    K --> L[Filtrage]
    L --> M[MMR diversity]
    M --> N[Recommandations explicables]
```

## 2. Sources et ingestion

```mermaid
flowchart TD
    R[Requête API] --> S{Source demandée}
    S -->|AniList| A[Requête GraphQL]
    S -->|Jikan| J[Requête REST]
    S -->|Waifu.pics| W[Requête REST SFW]
    S -->|Toutes| T[Recherche cache puis AniList]

    A --> V[Filtrage adulte]
    J --> N[Nettoyage description]
    W --> C[Whitelist catégories]
    T --> V

    V --> X{URL HTTPS valide}
    N --> X
    C --> X
    X -->|Non| Y[Élimination]
    X -->|Oui| Z[Sanitisation]
    Z --> K[Extraction des traits]
    Z --> P[Stockage caractères et tags]
    K --> P
    P --> DB[(SQLite)]
```

AniList vérifie aussi que les œuvres associées ne sont pas exclusivement adultes. Les descriptions sont nettoyées pour retirer les balises HTML, les spoilers et les liens de formatage. Les URL doivent utiliser HTTPS.

## 3. Extraction des traits vérifiés

```mermaid
flowchart LR
    I[Description + série + catégorie] --> T[Recherche par expressions régulières]
    T --> A1[Personnalité]
    T --> A2[Apparence]
    T --> A3[Archétype]
    T --> A4[Comportement]
    T --> A5[Univers]
    T --> A6[Rôle]

    A1 --> O[Vecteurs de traits]
    A2 --> O
    A3 --> O
    A4 --> O
    A5 --> O
    A6 --> O

    O --> U{Valeur explicite trouvée}
    U -->|Oui| V[Conserver la valeur]
    U -->|Non| X[Vecteur vide pour cet axe]
```

Les six axes sont fixes :

1. Personnalité
2. Apparence ou style
3. Archétype
4. Comportement
5. Univers ou ambiance
6. Rôle narratif

Un axe absent est masqué pendant le calcul. Il n'est ni considéré comme mauvais ni inventé.

## 4. Construction du modèle corpus

```mermaid
flowchart TD
    C[Personnages du corpus] --> T[Texte nom + série + description]
    C --> G[Tags API nom + rang]
    C --> R[Traits vérifiés]
    C --> F[Nombre de favoris]

    T --> U[Normalisation et unigrammes]
    U --> B[Stemming léger]
    B --> I[Bigrammes]
    I --> TF[TF sous-linéaire]
    TF --> IDF[TF-IDF L2]
    I --> BM[BM25]

    G --> TG[Vecteurs Tag Rank × IDF]
    G --> CO[Co-occurrence pondérée]
    CO --> PP[PPMI bayésien avec shrinkage]

    R --> TR[DF des valeurs par axe]
    TR --> TI[IDF des traits]

    F --> PS[Popularité normalisée]
    PS --> PB[Baseline bayésienne médiane/max]
```

Les trois vues principales sont complémentaires :

| Vue | Représentation |
| --- | --- |
| Texte | TF-IDF sous-linéaire, bigrammes et BM25 |
| Tags | Rang API, IDF et cosinus |
| Traits | IDF par valeur, séparé sur les six axes |

## 5. Vectorisation du texte

```mermaid
flowchart LR
    X[Texte brut] --> A[Minuscules]
    A --> B[Suppression accents]
    B --> C[Suppression caractères]
    C --> D[Découpage mots]
    D --> E[Suppression stopwords]
    E --> F[Stemming léger]
    F --> G[Unigrammes]
    F --> H[Bigrammes avec underscore]
    G --> V[TF sous-linéaire]
    H --> V
    V --> I[Multiplication par IDF]
    I --> J[Normalisation L2]
    J --> K[Vecteur texte final]
```

Le TF sous-linéaire est :

```math
TF_{sub}(t,d) = 1 + \log(\text{count}(t,d))
```

Le vecteur TF-IDF est normalisé en L2 :

```math
\vec{v}_{norm} = \frac{\vec{v}}{\|\vec{v}\|_2} = \frac{\vec{v}}{\sqrt{\sum_i v_i^2}}
```

## 6. Similarité pair à pair

```mermaid
flowchart TD
    P[Personnage A] --> SIM
    Q[Personnage B] --> SIM

    SIM{Calcul multi-vues}
    SIM --> T[Cosinus traits 35 %]
    SIM --> G[Cosinus tags 45 %]
    SIM --> X[Texte TF-IDF + BM25 20 %]

    T --> R{Axe connu des deux côtés}
    R -->|Oui| WT[Similarité × poids utilisateur]
    R -->|Non| M[Ignore sans pénalité]

    G --> SG[Shrinkage par tags partagés]
    X --> TX[TF-IDF × 0.6 + BM25 symétrique × 0.4]

    WT --> AG[Rénormalisation des vues disponibles]
    SG --> AG
    TX --> AG
    AG --> CS[Similarité combinée]
```

La similarité tags applique un shrinkage :

```math
\text{TagSimilarity} = \text{Cosinus}(TagA, TagB) \times \frac{\text{shared}}{\text{shared} + 1}
```

La similarité texte combine :

```math
\text{TextSimilarity} = 0.6 \times \text{Cosinus}(\text{TFIDF}) + 0.4 \times \text{BM25}_{\text{symétrique}}
```

Les poids sont renormalisés si une vue manque de données.

## 7. Score des candidats

```mermaid
flowchart TD
    C[Candidats] --> P[Profil utilisateur]
    C --> K[Corpus complet]
    P --> M{Profil entraîné}
    K --> CM[Modèle corpus]

    M -->|Non| CS[Cold start]
    CS --> POP[Popularité bayésienne]
    CS --> IC[Complétude des informations]
    POP --> SC1[Score 15 à 95]
    IC --> SC1

    M -->|Oui| LR[Régression logistique L2]
    M -->|Oui| RC[Rocchio centroid]
    M -->|Oui| KN[Similarité k-NN multi-vues]
    M -->|Oui| TP[Tags prédits]

    LR --> E[Ensemble pondéré]
    RC --> E
    KN --> E
    TP --> B[Bonus lift prédit]

    E --> AD[Découverte + ajustement feedback]
    B --> AD
    AD --> SC2[Score 4 à 99]
```

L'ensemble personnalisé est :

| Composante | Poids |
| --- | ---: |
| Régression logistique | 38 % |
| Rocchio | 22 % |
| Similarité des traits | 16 % |
| Similarité des tags | 16 % |
| Texte | 8 % |

Les poids disponibles sont renormalisés si certains composants sont absents.

## 8. Régression logistique préférences

```mermaid
flowchart TD
    I[Interactions utilisateur] --> Y[Cible continue -1 à 1]
    Y --> SA{Feedback, favoris, notes}
    SA --> FE[Vecteur caractéristique]

    FE --> TR[Traits × poids axe]
    FE --> TA[Tags × rang × IDF]
    FE --> SE[Série]
    FE --> TE[10 termes TF-IDF]

    TR --> X[Vecteur L2 normalisé]
    TA --> X
    SE --> X
    TE --> X

    X --> GD[Descente de gradient]
    GD --> RG[Régularisation L2 lambda 0.35]
    RG --> SIG[Sigmoïde]
    SIG --> PR[Probabilité utilisateur]

    X --> RO[Prototypes positifs/négatifs]
    RO --> RC[Cosinus Rocchio]
```

La cible synthétique combine les signaux :

- rating : $(score - 5.5)/4.5$
- like : $0.85$
- neutral : $0$
- dislike : $-0.75$
- pas intéressé : $-1$
- favori : $1$

Le modèle utilise 140 époques maximum, un taux d'apprentissage de 0.45 et une régularisation L2 de 0.35.

La prédiction passe par une sigmoïde :

```math
P(y=1)=\frac{1}{1+e^{-z}}, \qquad z=b+\sum_i w_i x_i
```

## 9. Rocchio centroid

```mermaid
flowchart LR
    EP[Exemples positifs] --> CP[Somme pondérée positive]
    EN[Exemples négatifs] --> CN[Somme pondérée négative]
    CP --> R[Centroid = positif - 0.55 × négatif]
    CN --> R
    R --> LN[Normalisation L2]
    LN --> CO[Cosinus avec candidat]
```

Le Rocchio est particulièrement utile avec peu d'interactions, où la régression peut manquer de données pour tous les traits.

## 10. Prédiction des tags

```mermaid
flowchart TD
    C[Personnage sans certains tags] --> K[k plus proches voisins]
    V[Vecteur tags actuel] --> K
    K --> S[Similarité multi-vues]
    S --> N[Top 8 voisins]
    N --> H[Tags observés chez voisins]

    V --> PPMI[Graph PPMI]
    PPMI --> H2[Tags co-occurrents]

    H --> BAY[Postérieur bayésien]
    H2 --> BAY
    PRIOR[Prior Laplace P tag] --> BAY

    BAY --> LIFT[Lift statistique]
    LIFT --> FIL[Filtres anti-bruit]
    FIL --> PREF[Boost appris utilisateur]
    PREF --> TOP[Top 5 prédictions]
```

Un voisin reçoit un noyau exponentiel basé sur la similarité :

```math
\text{neighborWeight} = \text{similarity}^{1.6}
```

Le postérieur utilise une régularisation vers le prior :

```math
P(t|N) = \frac{\text{weightedHit} + 0.25 \times P(t)}{\text{totalWeight} + 0.25}
```

Un tag est rejeté s'il présente trop peu de lift ou reste trop générique. La carte finale contient confiance, lift, PPMI, personnages sources et alignement avec les préférences apprises.

## 11. PPMI décalé

```mermaid
flowchart LR
    CO[Co-occurrence pondérée] --> PA[P de tag A]
    CO --> PB[P de tag B]
    CO --> PAB[P conjointe]
    PA --> PMI[PMI = log2 PAB / PA × PB]
    PB --> PMI
    PAB --> PMI
    PMI --> POS{PMI positif}
    POS -->|Oui| SUP[Multiplication par support]
    POS -->|Non| ZERO[0]
    SUP --> PPMI[PPMI shrinké]
```

La formule est :

```math
\text{PPMI}(a,b) = \max\left(0, \text{PMI}(a,b) \times \frac{\text{coWeight}}{\text{coWeight}+1.5}\right)
```

## 12. Validation croisée des tags

```mermaid
flowchart TD
    C[Personnages avec 3+ tags] --> E[Échantillon jusqu'à 60]
    E --> M[Masquer 1 tag]
    M --> MV[Conserver les autres tags]
    MV --> P[Prédire les tags]
    P --> CMP[Comparer au tag masqué]
    CMP --> H[Hit@5]
    CMP --> PR[Precision@3]
    CMP --> R[Recall@5]
    CMP --> MRR[MRR]

    M --> X[Exclure toute la même série]
    X --> P

    BASE[Top 5 tags globaux] --> BH[Baseline Hit@5]
```

Cette procédure correspond à une validation LOSO-CV inter-séries, afin d'éviter qu'un personnage soit deviné grâce à une autre fiche de la même série.

## 13. MMR diversité

```mermaid
flowchart TD
    S[Liste scorée filtrée] --> TOP[Meilleur score]
    TOP --> SEL[Liste sélectionnée]
    SEL --> LOOP{Atteindre limite}

    LOOP -->|Non| C[Chaque candidat restant]
    C --> REL[Relevance normalisée]
    C --> MS[Similarité maximale aux éléments sélectionnés]
    REL --> MMR
    MS --> MMR

    MMR[MMR = 0.72 × relevance - 0.28 × similarité]
    MMR --> WIN[Gagnant MMR maximal]
    WIN --> SEL
    LOOP -->|Oui| OUT[Liste diversifiée]
```

Avant MMR, une pénalité supplémentaire de 0.18 est ajoutée pour les personnages d'une même série.

## 14. Classification du bucket

```mermaid
flowchart TD
    X[Candidat] --> CS{Cold start}

    CS -->|Oui| CP[Popularité élevée + tags riches]
    CP -->|Oui| D1[Similarité directe]
    CP -->|Non| CN[Nouveauté élevée]
    CN -->|Oui| D2[Découverte proche]
    CN -->|Non| D3[Exploration libre]

    CS -->|Non| SIM[Similarité max >= 34 % ou ML >= 68 %]
    SIM -->|Oui| D1
    SIM -->|Non| NEW[Nouvelle série + proximité ou tag prédit]
    NEW -->|Oui| D2
    NEW -->|Non| D3
```

## 15. Confiance et confiance du score

```mermaid
flowchart LR
    C[Couverture des 6 axes] --> CONF
    T[Richesse des tags API] --> CONF
    N[Nombre d'exemples ML] --> CONF
    CONF[Score brut de confiance] --> CAP[18 + 32% couverture + 22% richesse + 26% échantillon]
    CAP --> R[Limite 15 à 95]
    R --> L{Seuil}
    L -->|>=70| HIGH[Élevée]
    L -->|>=45| MED[Moyenne]
    L -->|Autre| LOW[Faible]
```

## 16. Comparaison de deux personnages

```mermaid
flowchart TD
    L[Personnage gauche] --> AX[Comparaison 6 axes]
    R[Personnage droite] --> AX
    L --> T[Tags communs]
    R --> T
    L --> X[Texte et tags]
    R --> X

    AX --> J{Valeurs des deux côtés}
    J -->|Aucun| UK[Inconnu non pénalisé]
    J -->|Intersection >=75%| MATCH[Commun]
    J -->|Intersection >0| PART[Partiel]
    J -->|Aucune intersection| DIFF[Distinct]

    T --> TT[Liste des tags API communs]
    X --> SS[Pourcentages de similarité]
    SS --> OUT[Résultat transparent]
```

## 17. Pipeline API complet

```mermaid
sequenceDiagram
    participant UI as Interface
    participant API as Express
    participant DB as SQLite
    participant SRC as Sources externes
    participant ML as Moteur ML

    UI->>API: GET /api/recommendations
    API->>DB: Lire cache et interactions
    API->>SRC: Rafraîchir AniList si nécessaire
    SRC-->>API: Personnages SFW
    API->>DB: Mettre le corpus en cache
    API->>ML: Construire modèle corpus
    API->>ML: Entraîner préférences utilisateur
    ML-->>API: Scores, tags prédits, facteurs
    API->>ML: MMR réordonnancement
    ML-->>API: Liste diversifiée
    API-->>UI: Recommandations explicables

    UI->>API: POST like, dislike ou favori
    API->>DB: Enregistrer feedback
    API-->>UI: Statistiques mises à jour
```

## Résumé des composants

| Composant | Implémentation |
| --- | --- |
| Nettoyage texte | Normalisation, accents, stopwords, stemming |
| N-grammes | Unigrammes + bigrammes |
| Texte | TF-IDF sous-linéaire + BM25 |
| Tags | Rang API + IDF + PPMI |
| Traits | Vecteurs épars par six axes |
| Préférences | Régression logistique L2 |
| Prototype | Rocchio positif/négatif |
| Prédiction tags | k-NN bayésien, PPMI, lift |
| Diversité | Maximal Marginal Relevance |
| Évaluation tags | LOSO-CV, Hit@5, Precision@3, Recall@5, MRR |
