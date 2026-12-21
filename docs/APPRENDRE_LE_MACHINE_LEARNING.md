# Le machine learning pour les débutants

*Un guide pratique pour comprendre comment une machine apprend à partir d’exemples — sans avoir besoin d’être mathématicien.*

---

## Comment lire ce guide

Ce guide part de zéro. Il présente les idées une par une, avec des exemples du quotidien et des liens avec le moteur de recommandation de ce projet. Les termes techniques sont expliqués au moment où ils deviennent utiles.

Les diagrammes Mermaid décrivent visuellement les étapes. Ils s’affichent dans plusieurs visionneuses Markdown, mais pas toujours après un simple copier-coller dans Word ou Google Docs. Dans ce cas, gardez les titres et les légendes, ou recréez les boîtes et les flèches avec l’outil de diagramme de votre document.

> **À retenir tout de suite :** le machine learning ne consiste pas à donner une conscience à un ordinateur. C’est une façon de lui faire repérer des régularités dans des exemples afin qu’il puisse faire une prédiction sur un cas nouveau.

## 1. Une machine qui apprend, ça veut dire quoi ?

Imaginez que vous cherchez à deviner si une personne aimera un nouveau film. Vous pourriez regarder les films qu’elle a déjà aimés, repérer ce qu’ils ont en commun, puis comparer le nouveau film à ces indices.

Un système de machine learning fait une chose semblable :

1. On lui donne des exemples.
2. On transforme ces exemples en informations qu’un ordinateur peut traiter.
3. Un **modèle** repère des relations utiles dans ces informations.
4. On utilise le modèle pour faire une prédiction sur un nouvel exemple.

```mermaid
flowchart LR
    A[Exemples] --> B[Informations utiles]
    B --> C[Apprentissage]
    C --> D[Modèle appris]
    D --> E[Nouvelle prédiction]
    E --> F[Retour : juste ou non ?]
    F -. amélioration .-> C
```

Le modèle n’a pas appris « le goût » comme une personne. Il a appris des relations dans les données qu’on lui a fournies. Si les exemples sont incomplets ou biaisés, ses résultats le seront aussi.

### Exemple : une playlist

Supposons que vous ayez aimé plusieurs chansons avec les caractéristiques suivantes :

| Chanson | Énergique ? | Style rock ? | Aimée ? |
|---|---:|---:|---:|
| A | Oui | Oui | Oui |
| B | Non | Non | Non |
| C | Oui | Non | Oui |

Une nouvelle chanson est énergique et plutôt rock. Le modèle peut estimer qu’elle a de bonnes chances de vous plaire. C’est une estimation fondée sur les exemples, pas une certitude.

## 2. Les quatre ingrédients de base

### Les données

Les **données** sont les exemples disponibles : des chansons, des messages, des photos ou des personnages de fiction.

### Les caractéristiques

Les **caractéristiques** (ou *features*) sont les informations utilisées pour décrire un exemple.

Pour une chanson : le rythme, la durée ou le genre. Pour un personnage : des tags, des traits de personnalité, une série ou une description.

> Une bonne caractéristique est une information qui peut aider à répondre à la question posée. Ajouter des informations inutiles ne rend pas automatiquement le modèle meilleur.

### La cible

La **cible** (ou *label*) est la réponse connue que l’on veut apprendre à prédire.

Exemple : si l’on veut prédire si une personne aimera un film, la cible peut être « aimé » ou « pas aimé ». Pour une prédiction de prix, la cible est un nombre.

### Le modèle

Le **modèle** est la méthode qui transforme les caractéristiques en prédiction. Il peut être simple — comme une règle — ou plus complexe.

## 3. Les principaux types d’apprentissage

### Apprentissage supervisé : apprendre avec des réponses

On donne au modèle des exemples accompagnés de la réponse attendue. C’est comme apprendre avec un corrigé.

```text
Caractéristiques + réponse connue → apprentissage → prédiction sur un nouvel exemple
```

Exemples :

- messages étiquetés « indésirable » ou « normal » ;
- photos étiquetées « chat » ou « chien » ;
- historique de notes utilisé pour estimer la note d’un nouveau film.

### Apprentissage non supervisé : chercher des groupes

On donne des exemples sans fournir la réponse attendue. Le système cherche des ressemblances ou des groupes.

Exemples :

- grouper des clients aux habitudes semblables ;
- repérer des thèmes récurrents dans une collection de textes.

Un groupe découvert par un modèle n’a pas forcément une signification évidente : il faut souvent l’interpréter.

### Apprentissage par renforcement : apprendre par essais et retours

Un agent choisit une action, reçoit une récompense ou une pénalité, puis ajuste ses choix au fil du temps.

Exemples simplifiés : apprendre à jouer à un jeu ou à se déplacer dans un environnement. Ce n’est généralement pas nécessaire pour commencer un petit moteur de recommandations fondé sur les préférences enregistrées.

## 4. Classification ou régression ?

Ces mots désignent deux genres de questions supervisées.

| Type | Question | Exemple de réponse |
|---|---|---|
| **Classification** | À quelle catégorie appartient cet exemple ? | « indésirable » ou « normal » |
| **Régression** | Quelle valeur numérique faut-il estimer ? | un prix de 25,50 € |

Prédire si un personnage vous plaira est une **classification** si le résultat est « oui/non ». Prédire une note de 1 à 10 ressemble plutôt à une **régression**.

Un modèle peut aussi produire une **probabilité**, par exemple « environ 70 % selon ce modèle ». Ce n’est ni une garantie ni nécessairement une probabilité parfaitement calibrée.

## 5. Comment un modèle apprend-il ?

On peut imaginer le modèle comme une recette contenant des réglages. Pendant l’apprentissage, il ajuste ces réglages pour mieux correspondre aux exemples connus.

```mermaid
flowchart TD
    A[Exemples connus] --> B[Le modèle fait des prédictions]
    B --> C[On compare aux réponses connues]
    C --> D[On mesure les erreurs]
    D --> E[On ajuste les paramètres]
    E --> B
    B --> F[Modèle prêt à être évalué]
```

Dans une méthode courante, une **fonction de perte** mesure à quel point les prédictions sont éloignées des réponses attendues. L’apprentissage cherche à réduire cette erreur sur les exemples utilisés.

**Paramètres** et **hyperparamètres** sont deux choses différentes :

- Les paramètres sont réglés automatiquement pendant l’apprentissage.
- Les hyperparamètres sont des choix faits par la personne qui configure le modèle, par exemple la force de régularisation ou le nombre de voisins examinés.

## 6. Le partage le plus important : entraînement et test

Une erreur classique consiste à évaluer un modèle sur les mêmes exemples que ceux qui lui ont servi à apprendre. Il peut alors sembler très performant sans savoir répondre correctement à des cas nouveaux.

On sépare donc généralement les exemples :

- **Entraînement** : pour apprendre.
- **Validation** : pour comparer ou régler des modèles.
- **Test** : pour une évaluation finale sur des exemples tenus à l’écart.

```mermaid
flowchart LR
    A[Toutes les données] --> B[Entraînement]
    A --> C[Validation]
    A --> D[Test final]
    B --> E[Apprendre]
    C --> F[Choisir les réglages]
    D --> G[Estimer le comportement sur de nouveaux cas]
```

La séparation doit être pensée pour le problème. Par exemple, si plusieurs personnages d’une même série se retrouvent à la fois dans l’entraînement et dans le test, le modèle peut reconnaître la série plutôt que généraliser à de nouvelles séries. Écarter une série entière pendant le test rend l’évaluation plus exigeante et parfois plus réaliste.

## 7. Le piège du surapprentissage

Le **surapprentissage** (ou *overfitting*) arrive quand le modèle mémorise trop bien les exemples d’entraînement, y compris leurs détails accidentels, au lieu d’apprendre des régularités qui se reproduisent.

**Analogie :** un élève mémorise les réponses d’un exercice précis, mais ne comprend pas la méthode. Il réussit le même exercice et échoue dès que les nombres changent.

Signes possibles :

- excellents résultats sur l’entraînement, mais moins bons sur des données non vues ;
- prédictions très sensibles à de petits changements dans les exemples ;
- modèle trop compliqué par rapport au volume de données disponibles.

Quelques moyens de le limiter :

- évaluer sur des exemples réellement tenus à l’écart ;
- collecter des exemples variés et représentatifs ;
- préférer un modèle plus simple quand les données sont rares ;
- utiliser la **régularisation**, qui décourage les réglages exagérément complexes.

## 8. Comment juger les résultats ?

La **précision** n’est pas toujours suffisante. Supposons que seulement 1 message sur 100 soit indésirable : un système qui répond toujours « normal » a 99 % de réussite, mais ne détecte aucun message indésirable.

Quelques mesures utiles :

- **Exactitude** (*accuracy*) : part de toutes les réponses correctes.
- **Précision** (*precision*) : parmi les cas signalés positifs, combien le sont vraiment ?
- **Rappel** (*recall*) : parmi les vrais cas positifs, combien ont été trouvés ?
- **F1** : compromis entre précision et rappel.
- **Top-k** : la bonne réponse apparaît-elle parmi les k premières suggestions ?

Pour un outil de recommandation, on peut aussi vérifier si les suggestions sont variées, pertinentes et suffisamment expliquées. Une mesure doit correspondre au besoin réel, pas seulement être facile à calculer.

## 9. Faire se rencontrer deux exemples

Pour recommander des choses semblables, il faut une manière de mesurer leur ressemblance.

### Représenter un exemple par des nombres

Un ordinateur ne comprend pas directement « énergique » ou « aventure ». On peut représenter les tags par des nombres :

```text
Tags :      aventure   comédie   magie   sombre
Personnage A:    1         1        0        0
Personnage B:    1         0        1        0
Personnage C:    0         0        0        1
```

A et B partagent un tag. C semble très différent selon ces informations. Cette représentation s’appelle un **vecteur** : une liste ordonnée de nombres.

### Similarité cosinus, en version intuitive

La similarité cosinus compare surtout la direction de deux vecteurs : est-ce qu’ils pointent vers des caractéristiques semblables ? Elle vaut souvent près de 1 pour des vecteurs très semblables, près de 0 pour des vecteurs sans lien et parfois moins de 0 si les valeurs peuvent être négatives.

Dans un système de tags où les valeurs sont positives, elle sert à comparer des profils même si l’un contient davantage de tags que l’autre. Ce n’est pas une vérité universelle : le résultat dépend toujours de la façon dont les données ont été représentées.

## 10. Quand les données sont du texte

Pour comparer des descriptions, il faut convertir le texte en nombres. Une approche connue est **TF-IDF** :

- **TF** donne plus de poids à un mot qui apparaît souvent dans un document.
- **IDF** réduit le poids d’un mot présent partout et augmente l’importance des mots plus distinctifs.

Par exemple, dans des descriptions de personnages, « personnage » est probablement trop courant pour distinguer les profils. Un terme rare comme « alchimiste » peut être plus informatif.

Les mots voisins comptent aussi : « maître des ombres » peut être plus utile comme expression que trois mots considérés séparément. Ces groupes de mots sont parfois appelés **n-grammes**.

> TF-IDF ne comprend pas le sens comme un humain. Il repère des motifs dans les mots. Deux phrases de sens proche avec un vocabulaire différent peuvent donc paraître éloignées.

## 11. Exemple concret : recommander un personnage

Imaginons qu’une personne ait aimé plusieurs personnages et en ait rejeté un autre. Le système peut :

1. enregistrer les retours ;
2. décrire les personnages avec des informations connues : tags, texte, série et traits disponibles ;
3. comparer ces descriptions aux préférences observées ;
4. estimer quels candidats semblent prometteurs ;
5. afficher les recommandations en expliquant les indices utilisés.

```mermaid
flowchart LR
    A[Retours de la personne] --> C[Profil de préférences]
    B[Informations sur les personnages] --> D[Représentations numériques]
    C --> E[Scorer les candidats]
    D --> E
    E --> F[Retirer les résultats non souhaités]
    F --> G[Ajouter de la diversité]
    G --> H[Recommandations expliquées]
```

### Un mini-exemple à la main

Les préférences enregistrées sont :

| Exemple | aventure | humour | magie | Retour |
|---|---:|---:|---:|---|
| A | 1 | 1 | 0 | aimé |
| B | 1 | 0 | 1 | aimé |
| C | 0 | 0 | 1 | pas aimé |

On pourrait supposer que l’aventure et la magie ont parfois été appréciées, mais que la magie seule ne suffit pas. C’est une hypothèse basée sur très peu d’exemples : le système devrait rester prudent, demander plus de retours et éviter de prétendre connaître parfaitement les goûts de la personne.

## 12. Les ingrédients du moteur de ce projet

Le document [`ML_ARCHITECTURE.md`](ML_ARCHITECTURE.md) décrit le moteur réel en détail. Voici ses idées principales en langage courant :

| Terme technique | Explication simple |
|---|---|
| **Données en cache** | Garder localement des informations déjà récupérées pour éviter de les redemander inutilement. |
| **TF-IDF et BM25** | Deux façons complémentaires de comparer des textes en tenant compte des mots importants. |
| **Tags pondérés** | Comparer les tags en donnant davantage d’importance à ceux qui distinguent réellement les personnages. |
| **Traits vérifiés** | Comparer des caractéristiques extraites si elles sont explicitement présentes, sans inventer une valeur manquante. |
| **Régression logistique** | Apprendre quels indices sont associés à des retours positifs ou négatifs, puis produire un score. |
| **Rocchio** | Construire un profil moyen des exemples aimés et le rapprocher des candidats, en tenant aussi compte des exemples rejetés. |
| **k plus proches voisins (k-NN)** | Chercher les exemples connus les plus semblables au candidat. |
| **PPMI** | Repérer quels tags apparaissent ensemble plus souvent que ce qu’on attendrait par hasard. |
| **Cold start** | Démarrage sans assez de retours personnels ; le système s’appuie alors sur des informations générales et doit rester prudent. |
| **MMR** | Réordonner la liste pour garder de bons résultats sans proposer presque la même chose plusieurs fois. |

Le moteur combine plusieurs indices plutôt que de dépendre d’une seule méthode. Un personnage peut manquer de descriptions ou de tags : dans ce cas, certains calculs sont ignorés ou leur poids est ajusté. Une information absente ne devrait pas automatiquement compter comme une information négative.

### Pourquoi faut-il de la diversité ?

Si l’on classe uniquement par score, les dix premiers résultats risquent d’être presque identiques. Une méthode de diversité comme MMR cherche un compromis : rester pertinent tout en évitant les répétitions.

**Analogie :** si vous demandez dix idées de repas, vous ne voulez sans doute pas dix variantes du même sandwich, même si ce sandwich correspond très bien à vos goûts.

## 13. Ce qu’un score veut — et ne veut pas — dire

Un score de recommandation sert surtout à classer des candidats les uns par rapport aux autres dans un contexte donné. Sauf calibration et vérification spécifiques, un score de 80 ne veut pas dire automatiquement « 80 % de chances que cette personne aime ce personnage ».

La **confiance** peut refléter la quantité et la qualité des informations disponibles. Elle ne transforme pas une hypothèse en certitude. Plus un profil contient peu d’exemples ou des données incomplètes, plus il faut interpréter ses recommandations avec prudence.

Une explication utile peut dire : « proposé parce que plusieurs tags et traits ressemblent à ceux des personnages aimés ». Elle ne devrait pas présenter cette ressemblance comme une preuve.

## 14. Limites et bonnes habitudes

- **Des données biaisées donnent des résultats biaisés.** Si une source est incomplète, certains profils seront moins bien représentés.
- **Une corrélation n’est pas une cause.** Deux tags qui apparaissent souvent ensemble ne prouvent pas que l’un provoque l’autre.
- **Peu d’exemples = grande incertitude.** Il vaut mieux signaler cette limite que masquer l’incertitude par un score précis.
- **Les données personnelles méritent de la prudence.** Ne collectez que ce qui est utile, protégez ce qui doit l’être et expliquez son usage.
- **Une recommandation n’est pas un jugement définitif.** Donnez à la personne des moyens de corriger les résultats.
- **Évaluez sur le bon scénario.** Un test facile, qui ressemble trop aux exemples d’entraînement, peut donner une confiance trompeuse.

## 15. Petit glossaire

| Terme | Définition simple |
|---|---|
| **Algorithme** | Suite de règles ou de calculs utilisée pour résoudre un problème. |
| **Modèle** | Résultat de l’apprentissage, utilisé ensuite pour produire des prédictions. |
| **Donnée** | Exemple ou information fournie au système. |
| **Caractéristique (*feature*)** | Information utilisée pour décrire un exemple. |
| **Cible (*label*)** | Réponse connue que l’on souhaite apprendre à prédire. |
| **Entraînement** | Étape où le modèle ajuste ses paramètres à partir d’exemples. |
| **Prédiction** | Estimation produite par le modèle pour un cas. |
| **Vecteur** | Liste ordonnée de nombres représentant un exemple. |
| **Poids** | Nombre qui indique l’importance donnée à une caractéristique dans un calcul. |
| **Biais des données** | Déséquilibre dans les exemples qui peut conduire à des résultats injustes ou trompeurs. |
| **Surapprentissage** | Apprentissage trop spécifique aux exemples connus, qui généralise mal. |
| **Généralisation** | Capacité à fonctionner sur des exemples nouveaux. |
| **Métrique** | Mesure utilisée pour évaluer un résultat. |
| **Baseline** | Résultat simple servant de point de comparaison aux méthodes plus complexes. |

## 16. Par où commencer pour apprendre ?

Un bon ordre de découverte est :

1. Comprendre les données, caractéristiques et cibles.
2. Distinguer classification et régression.
3. Apprendre à séparer entraînement et test.
4. Comprendre le surapprentissage et les métriques.
5. Manipuler des vecteurs, des distances et des similarités.
6. Essayer un petit jeu de données avant de passer à un système complexe.
7. Comparer toute méthode avancée à une baseline simple.

### Exercices pour vérifier sa compréhension

1. Pour filtrer des courriels, donnez deux caractéristiques et une cible possible.
2. Expliquez pourquoi évaluer un modèle sur ses exemples d’entraînement peut être trompeur.
3. Imaginez un système de recommandations qui donne toujours des résultats très semblables. Quel problème remarquez-vous ?
4. Un candidat n’a aucune description. Est-ce forcément un mauvais candidat ? Pourquoi ?
5. Proposez une baseline simple pour recommander des films sans historique personnel.

## En une phrase

**Le machine learning apprend des régularités à partir d’exemples pour produire des estimations sur de nouveaux cas ; la qualité des données, de l’évaluation et des explications compte autant que l’algorithme choisi.**
