---
name: "hungry-image-generation"
description: "Generate, evaluate, and refine dish-first AI food images for the Hungry mobile app. Enforces authentic merchant plating and packaging design, strict 1:1 menu element isolation (zero uninvited garnishes, zero uninvited set items like eggs/drinks), zero uninvited hallucinations, and authentic dish texture, doneness, color, and regional Singapore F&B characteristics."
---

# Hungry Image Generation & Evaluation Skill

This skill defines the universal standards, prompt templates, negative prompt boundaries, and quality audit criteria for generating and evaluating AI food dish images across the Hungry app.

---

## 1. Core Visual Principle: Authentic Plating & Packaging Standard

> [!IMPORTANT]
> **Do NOT force all foods onto generic white porcelain plates.**
> The vessel, plating, or packaging must reflect the **authentic original presentation and packaging design** used by the merchant. A dish's identity and diner recognition rely heavily on how it is authentically served.

### Plating & Packaging Guidelines by Food Category:

| Food Category / Brand Type | Authentic Serving Vessel & Packaging | What to AVOID |
| :--- | :--- | :--- |
| **Bento & Takeaway Rice Boxes** | **Open rectangular cardboard takeout bento box / craft paper rice carton** showing the rice base, neatly sliced protein, sauce drizzle, and side toppings. | Flat porcelain plates that erase the "box" identity. |
| **Pizza by the Slice** | Individual **triangular cardboard takeaway slice box / greaseproof paper holder** showing single cut slice with melted pull. | Whole round Italian pizzas on ceramic dinner plates with knife/fork. |
| **Street Snack Pouches & Pretzels** | Authentic **greaseproof paper bag pouch, paper sleeve, or paper cup** (e.g. pretzel stix cup, fried cutlet paper bag). | Fine-dining ceramic plates with metal cutlery. |
| **Dim Sum & Steamed Buns** | Traditional circular **bamboo steamer baskets** with parchment paper liner, showing delicate steam and translucent dumpling skins. | Cold ceramic dinner plates without steaming baskets. |
| **Sizzling Dishes & Steaks** | Sizzling heavy **cast-iron hotplates with wooden underliner** (e.g. iconic cow-shaped steak hotplates) or rustic earthenware **claypots** with charred rims and bubbly gravy. | Flat white ceramic dinner plates. |
| **Giant Japanese Curry Platters** | Giant signature **wide shallow circular metal or melamine platter (35cm–41cm)** with a deep pool of dark Japanese demi-glace curry, katsu cutlet, and shredded cabbage mound. | Small standard Western dinner plates. |
| **Japanese Yakitori Bento** | Charcoal-grilled glazed skewers in a **rectangular bento container** over a bed of steamed Japanese rice with sweet tare sauce drizzle. | Loose skewers scattered on dinner plates. |
| **Fast Food Burgers & Sandwiches** | Served casually in an **open cardboard clamshell, parchment burger paper wrapper, sub deli wrap, or fast-food tray**, with fries in a signature paper carton/pocket. | Stiff fine-dining porcelain dinnerware with metal cutlery. |
| **Traditional Kopitiam Breakfast** | Retro Singapore kopitiam **thick ceramic green-floral motif cup and saucer** for Kopi/Teh, small egg saucer with soft-boiled eggs, and retro toast plate. | Modern western latte glasses or oversized mugs. |
| **Hawker Street Classics** | Authentic **melamine hawker plates, shallow noodle bowls, or banana-leaf lined platters** with small chili condiment saucers. | High-end French bistro presentation. |
| **Full-Service Dine-In** | The restaurant's signature serving platters (e.g. large oval ceramic fish plates, deep noodle sharing platters, sundae tulip glasses). | Disposable plastic containers. |

---

## 2. The 5 Cardinal Verification Rules (Strict Quality Standards)

Every generated dish image must pass these 5 rules before being accepted:

### Rule 1: Strict 1:1 Menu Element Isolation (Zero Micro-Garnish & Zero Set Hallucinations)
- **The generated image MUST STRICTLY ONLY show what is in the original menu image.**
- **Zero Micro-Garnishes (Savory/Uninvited Garnish):**
  - Do NOT add chopped spring onions, parsley flakes, microgreens, chives, sesame seeds, or herb sprigs unless they are visibly present in the authentic menu photo.
- **Identifying Garnishes, Drink Decorations & Product-Content Props (Permitted Exception):**
  - If a garnish or prop serves **for decoration or to visually identify the type of dish, drink, or packaged snack** (for example, a lemongrass stalk for lemongrass tea, a ginger slice for ginger tea, a citrus/herb garnish on a drink, or a small neat sample of nuts/seeds/granola beside a jar or pouch to show the contents), **leave it in the image**. Beverages, infusions, and packaged mixes that are hard to distinguish without a reference photo should retain their identifying garnish/prop when present in the official image or helpful for recognition.
- **Zero Set Hallucinations on A La Carte Items:**
  - If the menu item is an a la carte item (e.g. single toast, burger, noodles), generate **strictly only the item itself**.
  - **NEVER** add soft-boiled eggs, coffee cups, tea cups, drinks, dipping bowls, or side fries unless the original reference image is explicitly a complete combo/set meal showing those items.
- **Zero Table Clutter:**
  - **NEVER** scatter arbitrary loose coffee beans, loose tea leaves, sugar cubes, messy crumbs, or stray unrelated condiments on the table surface. Keep the background clean and purposeful (retaining only intentional identifying garnishes or product-content props as noted above).

### Rule 2: Authentic Plating & Packaging Design (Official Menu Priority)
- **Official Menu Image Takes Precedence:** Always check the merchant's **official menu image** first. If the official menu photo intentionally shows a fast-food item bare/opened to reveal its filling (e.g., an opened pie) or plated on a white plate (e.g., a plated breakfast meal), match the official presentation rather than forcing takeaway packaging.
- Otherwise, present the dish in its recognizable authentic merchant vessel or packaging (e.g. open bento rice box, bamboo steamer, sizzling hotplate, burger wrapper, slice box), and never default to a flat white porcelain dinner plate for foods defined by takeaway or specialized cooking vessels.

### Rule 3: Strict 1:1 Ingredient & Constituent Completeness
- Every component, side dish, sauce dip, or garnish that exists in the authentic menu item **MUST** be shown in the generated image.
- **Platters & Combos:** If a meal includes chicken, tenders, dipping sauces, and fries, **no constituent item may be omitted**.
- **Rice Boxes:** A rice box must contain the protein, rice base, sauce glaze, and specified toppings/pickles as shown on the merchant menu.

### Rule 4: Authentic Texture, Colour, and Doneness
- **Visible Toasting & Char Marks:**
  - Toast dishes must look visibly **toasted with dark golden-brown grill or char marks** and thin crispy texture.
  - It must **NEVER** look like soft, thick, pale untoasted white or yellow sandwich bread.
- **Cooked vs. Raw Doneness (Aburi / Seared):**
  - Flame-seared / Aburi items must **NOT look raw**.
  - The seafood/protein must exhibit an opaque, lightly cooked texture with visible torched grill/caramelization marks on toppings.
- **Patty & Bread Shapes:**
  - Fast-food items must honor their authentic geometry (e.g. rectangular fish fillets with melted cheese slice and no uninvited lettuce).
  - Rice burgers must use firm, cohesive, round grilled Japanese rice cakes with visible glaze—never loose scattered rice grains or regular bread buns.

### Rule 5: Brand Catalog Hygiene & Anti-Contamination
- **Zero Cross-Brand Contamination:** A fast-food fried chicken brand cannot have hawker prawn noodles, roti prata, oyster omelette, pan-seared barramundi, or laksa.
- If an item in a brand's crawl dataset clearly belongs to a different merchant or cuisine type, it must be **purged immediately** from the generation pipeline.

---

## 3. Standard Modular Prompt Generation Formula

When creating or fixing prompts for any dish, use this structured formula:

```text
Prompt:
[Dish Name & Brand]: Professional commercial food photography of {clean dish name} as served by {brand}.
[Vessel & Packaging]: {authentic vessel/packaging - e.g. "Served in an authentic open rectangular kraft cardboard takeout bento box" or "Presented in a traditional circular bamboo steamer basket" or "Served in an authentic individual triangular cardboard pizza slice box" or "Served on an authentic sizzling cast-iron hotplate with wooden trivet" or "Wrapped in authentic greaseproof fast-food deli paper"}.
[Composition & Exact 1:1 Elements]: {strictly list ONLY what is in the authentic photo, matching every ingredient, side, sauce, and topping 1:1 without adding anything uninvited}.
[Texture & Doneness]: {explicit physical characteristics - e.g. "craggy crispy batter, glistening savory glaze, visible dark brown grill marks on toasted bread, steaming hot, melted cheese slice"}.
[Lighting & Camera]: 45-degree angle food photography, soft diffuse studio lighting, sharp focus on primary food, shallow depth of field, commercial menu quality.

Negative Prompt:
extra uninvited food, uninvited fried egg, uninvited soft-boiled eggs, uninvited coffee, uninvited tea, uninvited drinks, uninvited French fries, uninvited dipping sauces, green garnish, chopped scallions, spring onions, parsley flakes, microgreens, cilantro, chives, herb sprigs, loose coffee beans, tea leaves, flat white plate for fast food, knife and fork on fast food, whole round pizza for slice box, extra plates, messy table, crumpled trash, dirty packaging, plastic wrap, text, watermark, logo, hands, utensils.
```

---

## 4. Image Review & Audit Checklist

Before approving any generated image into the Hungry media catalog, run this 8-point verification checklist:

1. [ ] **Authentic Vessel/Packaging (Official Menu Priority):** Does the presentation match the merchant's official menu photo first, or its authentic merchant serving format (open bento box, bamboo steamer, claypot, sizzling hotplate, fast-food wrap, or proper platter)?
2. [ ] **Strict 1:1 Element Isolation:** Does the image strictly show ONLY what is in the authentic photo? (Zero uninvited eggs, drinks, or sides on a la carte items).
3. [ ] **Zero Uninvited Micro-Garnish (With Identifying Exception):** Are there any uninvited chopped spring onions, parsley flakes, or herb sprigs that were not in the reference photo? *(Exception: keep decorative/identifying garnishes or product-content props such as a lemongrass stalk, ginger slice, or small sample of nuts/seeds beside a jar/pouch when needed to identify the item or present in the official photo.)*
4. [ ] **Zero Table Clutter:** Is the table free of arbitrary messy crumbs, loose coffee beans on non-coffee items, sugar cubes, or random unrelated condiment bottles?
5. [ ] **Ingredient Completeness:** Are all authentic sides, dips, and combo constituents present?
6. [ ] **Texture & Doneness:**
   - Is toast visibly toasted with dark grill marks?
   - Is seared/aburi fish cooked/opaque rather than raw?
   - Is the patty shape and topping authentic to the brand?
7. [ ] **Brand Catalog Hygiene:** Does this dish genuinely belong to this merchant's menu? (Zero cross-brand hawker/seafood leaks).
8. [ ] **No Artifacts:** Completely free of logos, watermarks, text, crumpled garbage, or plastic wrap?

If any check fails, reject the image and formulate the specific failure into the corrective prompt for re-generation.
