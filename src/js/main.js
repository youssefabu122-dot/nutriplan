import { emptyState, errorState, escapeHTML, loadingState, toast } from "./ui/components.js";

const API_BASE = "https://nutriplan-api.vercel.app/api";
const DAILY_GOALS = { calories: 2000, protein: 50, carbs: 250, fat: 65 };

class ApiService {
  async request(path) {
    const response = await fetch(`${API_BASE}${path}`);
    if (!response.ok) throw new Error(`Request failed (${response.status})`);
    return response.json();
  }
  categories() { return this.request("/meals/categories"); }
  areas() { return this.request("/meals/areas"); }
  randomMeals() { return this.request("/meals/random?count=25"); }
  searchMeals(query) { return this.request(`/meals/search?q=${encodeURIComponent(query)}`); }
  filterMeals(type, value) { return this.request(`/meals/filter?${type}=${encodeURIComponent(value)}&limit=25`); }
  meal(id) { return this.request(`/meals/${encodeURIComponent(id)}`); }
  searchProducts(query) { return this.request(`/products/search?q=${encodeURIComponent(query)}`); }
  productByBarcode(code) { return this.request(`/products/barcode/${encodeURIComponent(code)}`); }
}

class FoodLogStore {
  constructor(key = "nutriplan-food-log") { this.key = key; }
  read() {
    try { return JSON.parse(localStorage.getItem(this.key)) || []; }
    catch { return []; }
  }
  write(items) { localStorage.setItem(this.key, JSON.stringify(items)); }
  add(item) {
    const items = this.read();
    items.push({ ...item, logId: `${Date.now()}-${Math.random().toString(16).slice(2)}`, loggedAt: new Date().toISOString() });
    this.write(items);
  }
  remove(logId) { this.write(this.read().filter((item) => item.logId !== logId)); }
  clearToday() {
    const today = this.dateKey(new Date());
    this.write(this.read().filter((item) => this.dateKey(new Date(item.loggedAt)) !== today));
  }
  today() {
    const today = this.dateKey(new Date());
    return this.read().filter((item) => this.dateKey(new Date(item.loggedAt)) === today);
  }
  dateKey(date) { return date.toISOString().slice(0, 10); }
}

class NutriPlanApp {
  constructor() {
    this.api = new ApiService();
    this.store = new FoodLogStore();
    this.state = { meals: [], categories: [], areas: [], products: [], selectedMeal: null, view: "grid", productGrade: "all" };
    this.sections = {
      meals: ["search-filters-section", "meal-categories-section", "all-recipes-section"],
      details: ["meal-details"], products: ["products-section"], foodlog: ["foodlog-section"]
    };
  }

  async init() {
    this.bindStaticEvents();
    this.hideInitialSkeleton();
    this.showEmptyProducts();
    this.bindProductCategories();
    const route = this.routeFromLocation();
    await this.loadHome();
    if (route.page === "details" && route.id) await this.openMeal(route.id, false);
    else this.navigate(route.page, false);
  }

  hideInitialSkeleton() {
    const overlay = document.querySelector("#app-loading-overlay");
    if (overlay) overlay.style.display = "none";
  }

  bindStaticEvents() {
    const nav = document.querySelectorAll(".nav-link");
    const pages = ["meals", "products", "foodlog"];
    nav.forEach((link, index) => link.addEventListener("click", (event) => {
      event.preventDefault(); this.navigate(pages[index]);
    }));
    document.querySelector("#header-menu-btn")?.addEventListener("click", () => this.toggleSidebar(true));
    document.querySelector("#sidebar-close-btn")?.addEventListener("click", () => this.toggleSidebar(false));
    document.querySelector("#sidebar-overlay")?.addEventListener("click", () => this.toggleSidebar(false));
    window.addEventListener("popstate", async () => {
      const route = this.routeFromLocation();
      if (route.page === "details" && route.id) await this.openMeal(route.id, false);
      else this.navigate(route.page, false);
    });

    let searchTimer;
    document.querySelector("#search-input")?.addEventListener("input", (event) => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => this.searchMeals(event.target.value.trim()), 400);
    });
    document.querySelector("#grid-view-btn")?.addEventListener("click", () => this.setMealView("grid"));
    document.querySelector("#list-view-btn")?.addEventListener("click", () => this.setMealView("list"));
    document.querySelector("#search-product-btn")?.addEventListener("click", () => this.searchProducts());
    document.querySelector("#product-search-input")?.addEventListener("keydown", (event) => { if (event.key === "Enter") this.searchProducts(); });
    document.querySelector("#lookup-barcode-btn")?.addEventListener("click", () => this.lookupBarcode());
    document.querySelector("#barcode-input")?.addEventListener("keydown", (event) => { if (event.key === "Enter") this.lookupBarcode(); });
    document.querySelector("#clear-foodlog")?.addEventListener("click", () => this.clearFoodLog());
  }

  toggleSidebar(open) {
    document.querySelector("#sidebar")?.classList.toggle("open", open);
    document.querySelector("#sidebar-overlay")?.classList.toggle("active", open);
  }

  routeFromLocation() {
    const params = new URLSearchParams(location.search);
    const mealId = params.get("meal");
    if (mealId) return { page: "details", id: mealId };
    const queryPage = params.get("page");
    if (["products", "foodlog", "meals"].includes(queryPage)) return { page: queryPage };
    const path = location.pathname.split("/").filter(Boolean).pop();
    if (["products", "foodlog", "meals"].includes(path)) return { page: path };
    const hash = location.hash.replace("#", "");
    return { page: ["products", "foodlog", "meals"].includes(hash) ? hash : "meals" };
  }

  navigate(page = "meals", push = true) {
    if (!this.sections[page]) page = "meals";
    Object.values(this.sections).flat().forEach((id) => { const section = document.getElementById(id); if (section) section.style.display = "none"; });
    this.sections[page].forEach((id) => { const section = document.getElementById(id); if (section) section.style.display = ""; });
    const navIndex = { meals: 0, details: 0, products: 1, foodlog: 2 }[page];
    document.querySelectorAll(".nav-link").forEach((link, index) => {
      link.classList.toggle("bg-emerald-50", index === navIndex);
      link.classList.toggle("text-emerald-700", index === navIndex);
      link.classList.toggle("text-gray-600", index !== navIndex);
    });
    const titles = { meals: ["Meals & Recipes", "Discover delicious and nutritious recipes"], details: ["Meal Details", "Ingredients, instructions and nutrition"], products: ["Product Scanner", "Search packaged food by name or barcode"], foodlog: ["Food Log", "Track your daily nutrition"] };
    const header = document.querySelector("#header h1"); const subtitle = document.querySelector("#header p");
    if (header) header.textContent = titles[page][0]; if (subtitle) subtitle.textContent = titles[page][1];
    if (push) {
      const base = location.pathname.replace(/\/(meals|products|foodlog)$/, "") || "/";
      const url = page === "details" ? `${base}?meal=${this.state.selectedMeal?.id || ""}` : `${base}?page=${page}`;
      history.pushState({ page }, "", url);
    }
    this.toggleSidebar(false);
    if (page === "foodlog") this.renderFoodLog();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async loadHome() {
    document.querySelector("#categories-grid").innerHTML = loadingState("Loading categories...");
    document.querySelector("#recipes-grid").innerHTML = loadingState("Loading recipes...");
    try {
      const [categories, areas, meals] = await Promise.all([this.api.categories(), this.api.areas(), this.api.randomMeals()]);
      this.state.categories = categories.results || [];
      this.state.areas = areas.results || [];
      this.state.meals = (meals.results || []).slice(0, 25);
      this.renderCategories(); this.renderMeals(); this.renderAreaFilters();
    } catch (error) {
      document.querySelector("#categories-grid").innerHTML = errorState(error.message);
      document.querySelector("#recipes-grid").innerHTML = errorState(error.message);
    }
  }

  renderCategories() {
    const all = `<button class="category-card active-category bg-emerald-600 text-white rounded-xl p-3 text-center" data-category=""><i class="fa-solid fa-border-all text-xl mb-1"></i><p class="font-semibold text-sm">All</p></button>`;
    document.querySelector("#categories-grid").innerHTML = all + this.state.categories.map((cat) => `
      <button class="category-card bg-gray-50 hover:bg-emerald-50 border border-gray-200 rounded-xl p-3 text-center transition-all" data-category="${escapeHTML(cat.name)}">
        <img src="${escapeHTML(cat.thumbnail)}" alt="" class="w-12 h-12 object-contain mx-auto mb-1" loading="lazy">
        <p class="font-semibold text-gray-700 text-sm truncate">${escapeHTML(cat.name)}</p>
      </button>`).join("");
    document.querySelectorAll(".category-card").forEach((button) => button.addEventListener("click", () => this.filterMeals("category", button.dataset.category, button)));
  }

  renderAreaFilters() {
    const existing = document.querySelector("#area-filter-select");
    if (existing) existing.remove();
    const select = document.createElement("select");
    select.id = "area-filter-select";
    select.className = "border border-gray-200 rounded-xl px-4 py-3 bg-white text-gray-700 focus:border-emerald-500";
    select.setAttribute("aria-label", "Filter by cuisine");
    select.innerHTML = `<option value="">All cuisines</option>${this.state.areas.map((area) => `<option value="${escapeHTML(area.name)}">${escapeHTML(area.name)}</option>`).join("")}`;
    document.querySelector("#search-input")?.parentElement?.parentElement?.append(select);
    select.addEventListener("change", () => this.filterMeals("area", select.value));
  }

  mealCard(meal) {
    const list = this.state.view === "list";
    return `<article class="recipe-card bg-white rounded-2xl shadow-md overflow-hidden hover:shadow-xl transition-all cursor-pointer ${list ? "flex" : ""}" data-meal-id="${escapeHTML(meal.id)}" tabindex="0" role="button">
      <div class="relative ${list ? "w-52 shrink-0" : "h-48"}"><img src="${escapeHTML(meal.thumbnail)}" alt="${escapeHTML(meal.name)}" class="w-full h-full object-cover" loading="lazy"><span class="absolute top-3 left-3 px-2 py-1 bg-white/90 rounded-full text-xs font-semibold text-emerald-700">${escapeHTML(meal.category || "Recipe")}</span></div>
      <div class="p-4 flex-1"><h3 class="font-bold text-gray-900 text-lg mb-2 line-clamp-2">${escapeHTML(meal.name)}</h3><div class="flex items-center justify-between text-sm text-gray-500"><span><i class="fa-solid fa-location-dot text-emerald-500 mr-1"></i>${escapeHTML(meal.area || "International")}</span><span class="text-emerald-600 font-semibold">View recipe <i class="fa-solid fa-arrow-right ml-1"></i></span></div></div>
    </article>`;
  }

  renderMeals() {
    const grid = document.querySelector("#recipes-grid");
    const meals = this.state.meals.slice(0, 25);
    grid.className = this.state.view === "grid" ? "grid grid-cols-4 gap-5" : "grid grid-cols-1 gap-4";
    grid.innerHTML = meals.length ? meals.map((meal) => this.mealCard(meal)).join("") : emptyState("No recipes found");
    document.querySelector("#recipes-count").textContent = `${meals.length} recipe${meals.length === 1 ? "" : "s"} found`;
    document.querySelectorAll(".recipe-card").forEach((card) => {
      const open = () => this.openMeal(card.dataset.mealId);
      card.addEventListener("click", open);
      card.addEventListener("keydown", (event) => { if (["Enter", " "].includes(event.key)) { event.preventDefault(); open(); } });
    });
  }

  setMealView(view) {
    this.state.view = view;
    document.querySelector("#grid-view-btn")?.classList.toggle("bg-white", view === "grid");
    document.querySelector("#list-view-btn")?.classList.toggle("bg-white", view === "list");
    this.renderMeals();
  }

  async searchMeals(query) {
    if (!query) { await this.loadHome(); return; }
    document.querySelector("#recipes-grid").innerHTML = loadingState("Searching recipes...");
    try { const data = await this.api.searchMeals(query); this.state.meals = (data.results || []).slice(0, 25); this.renderMeals(); }
    catch (error) { document.querySelector("#recipes-grid").innerHTML = errorState(error.message); }
  }

  async filterMeals(type, value, activeButton) {
    if (type === "category") {
      document.querySelectorAll(".category-card").forEach((button) => button.classList.remove("bg-emerald-600", "text-white"));
      activeButton?.classList.add("bg-emerald-600", "text-white");
    }
    document.querySelector("#recipes-grid").innerHTML = loadingState("Filtering recipes...");
    try {
      const data = value ? await this.api.filterMeals(type, value) : await this.api.randomMeals();
      this.state.meals = (data.results || []).slice(0, 25); this.renderMeals();
    } catch (error) { document.querySelector("#recipes-grid").innerHTML = errorState(error.message); }
  }

  estimateNutrition(meal) {
    const seed = [...String(meal.id)].reduce((sum, char) => sum + char.charCodeAt(0), 0);
    const category = (meal.category || "").toLowerCase();
    const proteinBase = /beef|chicken|lamb|pork|seafood/.test(category) ? 32 : /vegetarian|vegan/.test(category) ? 14 : 20;
    const protein = proteinBase + seed % 13, carbs = 35 + seed % 38, fat = 9 + seed % 18;
    return { calories: Math.round(protein * 4 + carbs * 4 + fat * 9), protein, carbs, fat, fiber: 3 + seed % 8, servings: 4 };
  }

  youtubeEmbed(url) {
    if (!url) return "";
    try { const parsed = new URL(url); const id = parsed.searchParams.get("v") || parsed.pathname.split("/").filter(Boolean).pop(); return id ? `https://www.youtube.com/embed/${encodeURIComponent(id)}` : ""; }
    catch { return ""; }
  }

  async openMeal(id, push = true) {
    this.navigate("details", false);
    const section = document.querySelector("#meal-details");
    section.innerHTML = `<div class="max-w-7xl mx-auto">${loadingState("Loading meal details...")}</div>`;
    try {
      const data = await this.api.meal(id); const meal = data.result;
      if (!meal) throw new Error("Meal not found");
      meal.nutrients = this.estimateNutrition(meal); this.state.selectedMeal = meal;
      this.renderMealDetails(meal);
      if (push) this.navigate("details", true);
    } catch (error) { section.innerHTML = `<div class="max-w-7xl mx-auto">${errorState(error.message)}<button id="back-error" class="mt-4 text-emerald-600 font-semibold">Back to recipes</button></div>`; document.querySelector("#back-error")?.addEventListener("click", () => this.navigate("meals")); }
  }

  renderMealDetails(meal) {
    const n = meal.nutrients; const video = this.youtubeEmbed(meal.youtube);
    document.querySelector("#meal-details").innerHTML = `<div class="max-w-7xl mx-auto">
      <button id="back-to-meals-btn" class="flex items-center gap-2 text-gray-600 hover:text-emerald-600 font-medium mb-6"><i class="fa-solid fa-arrow-left"></i>Back to Recipes</button>
      <div class="bg-white rounded-2xl shadow-lg overflow-hidden mb-6"><div class="relative h-80 md:h-96"><img src="${escapeHTML(meal.thumbnail)}" alt="${escapeHTML(meal.name)}" class="w-full h-full object-cover"><div class="absolute inset-0 bg-gradient-to-t from-black/70 via-black/20 to-transparent"></div><div class="absolute bottom-0 left-0 right-0 p-8"><div class="flex gap-2 mb-3"><span class="px-3 py-1 bg-emerald-500 text-white text-sm font-semibold rounded-full">${escapeHTML(meal.category || "Recipe")}</span><span class="px-3 py-1 bg-blue-500 text-white text-sm font-semibold rounded-full">${escapeHTML(meal.area || "International")}</span></div><h1 class="text-3xl md:text-4xl font-bold text-white mb-3">${escapeHTML(meal.name)}</h1><div class="flex gap-6 text-white/90"><span><i class="fa-solid fa-utensils mr-2"></i>${n.servings} servings</span><span><i class="fa-solid fa-fire mr-2"></i>${n.calories} cal/serving</span></div></div></div></div>
      <button id="log-meal-btn" class="flex items-center gap-2 px-6 py-3 bg-blue-600 text-white rounded-xl font-semibold hover:bg-blue-700 mb-8"><i class="fa-solid fa-clipboard-list"></i>Log This Meal</button>
      <div class="grid grid-cols-1 lg:grid-cols-3 gap-8"><div class="lg:col-span-2 space-y-8">
        <div class="bg-white rounded-2xl shadow-lg p-6"><h2 class="text-xl font-bold mb-4"><i class="fa-solid fa-list-check text-emerald-600 mr-2"></i>Ingredients <span class="text-sm font-normal text-gray-500 float-right">${meal.ingredients?.length || 0} items</span></h2><div class="grid grid-cols-1 md:grid-cols-2 gap-3">${(meal.ingredients || []).map((item) => `<label class="flex items-center gap-3 p-3 bg-gray-50 rounded-xl hover:bg-emerald-50"><input type="checkbox" class="w-5 h-5"><span><strong>${escapeHTML(item.measure || "")}</strong> ${escapeHTML(item.ingredient)}</span></label>`).join("")}</div></div>
        <div class="bg-white rounded-2xl shadow-lg p-6"><h2 class="text-xl font-bold mb-4"><i class="fa-solid fa-shoe-prints text-emerald-600 mr-2"></i>Instructions</h2><div class="space-y-4">${(meal.instructions || []).filter((step) => step.trim()).map((step, index) => `<div class="flex gap-4 p-4 rounded-xl bg-gray-50"><div class="w-10 h-10 rounded-full bg-emerald-600 text-white flex items-center justify-center font-bold shrink-0">${index + 1}</div><p class="text-gray-700 leading-relaxed pt-2">${escapeHTML(step)}</p></div>`).join("")}</div></div>
        ${video ? `<div class="bg-white rounded-2xl shadow-lg p-6"><h2 class="text-xl font-bold mb-4"><i class="fa-solid fa-video text-red-500 mr-2"></i>Video Tutorial</h2><div class="relative aspect-video rounded-xl overflow-hidden"><iframe src="${video}" title="${escapeHTML(meal.name)} video" class="absolute inset-0 w-full h-full" allowfullscreen></iframe></div></div>` : ""}
      </div><aside><div class="bg-white rounded-2xl shadow-lg p-6 sticky top-24"><h2 class="text-xl font-bold mb-4"><i class="fa-solid fa-chart-pie text-emerald-600 mr-2"></i>Nutrition Facts</h2><p class="text-sm text-gray-500 mb-4">Estimated per serving</p><div class="text-center py-4 mb-5 bg-emerald-50 rounded-xl"><p class="text-sm text-gray-600">Calories</p><p class="text-4xl font-bold text-emerald-600">${n.calories}</p></div>${this.nutrientRow("Protein", n.protein, 50, "emerald")}${this.nutrientRow("Carbs", n.carbs, 250, "blue")}${this.nutrientRow("Fat", n.fat, 65, "purple")}${this.nutrientRow("Fiber", n.fiber, 30, "orange")}</div></aside></div></div>`;
    document.querySelector("#back-to-meals-btn").addEventListener("click", () => history.length > 1 ? history.back() : this.navigate("meals"));
    document.querySelector("#log-meal-btn").addEventListener("click", () => this.logMeal(meal));
  }

  nutrientRow(name, value, goal, color) { return `<div class="mb-4"><div class="flex justify-between mb-1"><span class="text-gray-700">${name}</span><strong>${Math.round(value)}g</strong></div><div class="w-full bg-gray-100 rounded-full h-2"><div class="bg-${color}-500 h-2 rounded-full" style="width:${Math.min(100, value / goal * 100)}%"></div></div></div>`; }

  logMeal(meal) {
    this.store.add({ type: "meal", sourceId: meal.id, name: meal.name, image: meal.thumbnail, nutrients: meal.nutrients });
    toast(`${meal.name} added to today's log`);
  }

  async searchProducts() {
    const query = document.querySelector("#product-search-input").value.trim();
    if (!query) {
      toast("Enter a product name", "error");
      return;
    }

    await this.loadProducts(() => this.api.searchProducts(query));
  }

  async lookupBarcode() {
    const code = document.querySelector("#barcode-input").value.trim();

    if (!/^\d{6,14}$/.test(code)) {
      toast("Enter a valid barcode", "error");
      return;
    }

    await this.loadProducts(async () => {
      const data = await this.api.productByBarcode(code);
      const results = [];

      if (data.result) {
        results.push(data.result);
      }

      return { results: results };
    });
  }

  showEmptyProducts() {
    this.state.products = [];

    const productsCount = document.querySelector("#products-count");
    const productsGrid = document.querySelector("#products-grid");
    const resultsTitle = document.querySelector("#products-grid").previousElementSibling.querySelector("h3");

    if (resultsTitle) {
      resultsTitle.style.display = "none";
    }

    if (productsCount) {
      productsCount.textContent = "Search for products to see results";
    }

    if (productsGrid) {
      productsGrid.innerHTML = `
        <div class="col-span-full flex flex-col items-center justify-center py-20 text-center">
          <div class="w-20 h-20 bg-gray-100 rounded-full flex items-center justify-center mb-5">
            <i class="fa-solid fa-box-open text-gray-300 text-4xl"></i>
          </div>
          <p class="text-gray-500 text-lg font-semibold">No products to display</p>
        </div>
      `;
    }
  }

  bindProductCategories() {
    const categoriesContainer = document.querySelector("#product-categories");

    categoriesContainer.innerHTML = `
      <button class="product-category-btn px-4 py-2 bg-orange-500 text-white rounded-lg font-medium whitespace-nowrap"><i class="fa-solid fa-wheat-awn mr-2"></i>Breakfast Cereals</button>
      <button class="product-category-btn px-4 py-2 bg-blue-500 text-white rounded-lg font-medium whitespace-nowrap"><i class="fa-solid fa-bottle-water mr-2"></i>Beverages</button>
      <button class="product-category-btn px-4 py-2 bg-purple-500 text-white rounded-lg font-medium whitespace-nowrap"><i class="fa-solid fa-cookie mr-2"></i>Snacks</button>
      <button class="product-category-btn px-4 py-2 bg-cyan-500 text-white rounded-lg font-medium whitespace-nowrap"><i class="fa-solid fa-cheese mr-2"></i>Dairy Products</button>
      <button class="product-category-btn px-4 py-2 bg-red-500 text-white rounded-lg font-medium whitespace-nowrap"><i class="fa-solid fa-apple-whole mr-2"></i>Fruits</button>
      <button class="product-category-btn px-4 py-2 bg-emerald-500 text-white rounded-lg font-medium whitespace-nowrap"><i class="fa-solid fa-carrot mr-2"></i>Vegetables</button>
      <button class="product-category-btn px-4 py-2 bg-amber-600 text-white rounded-lg font-medium whitespace-nowrap"><i class="fa-solid fa-bread-slice mr-2"></i>Breads</button>
      <button class="product-category-btn px-4 py-2 bg-rose-600 text-white rounded-lg font-medium whitespace-nowrap"><i class="fa-solid fa-drumstick-bite mr-2"></i>Meats</button>
      <button class="product-category-btn px-4 py-2 bg-blue-600 text-white rounded-lg font-medium whitespace-nowrap"><i class="fa-solid fa-snowflake mr-2"></i>Frozen Foods</button>
    `;

    const categoryButtons = document.querySelectorAll(".product-category-btn");

    categoryButtons.forEach((button) => {
      button.addEventListener("click", () => {
        this.showEmptyProducts();
      });
    });
  }

  async loadProducts(loader) {
    const resultsTitle = document.querySelector("#products-grid").previousElementSibling.querySelector("h3");

    if (resultsTitle) {
      resultsTitle.style.display = "block";
    }

    document.querySelector("#products-grid").innerHTML = loadingState("Searching products...");

    try {
      const data = await loader();
      this.state.products = data.results || [];
      this.state.productGrade = "all";
      this.renderProducts();
    } catch (error) {
      document.querySelector("#products-grid").innerHTML = errorState(error.message);
    }
  }

  renderProducts() {
    const products = this.state.products.filter((product) => {
      if (this.state.productGrade === "all") {
        return true;
      }

      return product.nutritionGrade === this.state.productGrade;
    });

    const productsCount = document.querySelector("#products-count");
    const productsGrid = document.querySelector("#products-grid");

    productsCount.textContent = products.length + " products found";

    if (products.length === 0) {
      productsGrid.innerHTML = emptyState("No products found", "Try another name or barcode");
      return;
    }

    const productsHTML = products.map((product, index) => {
      const nutrients = product.nutrients || {};
      const gradeColor = this.gradeColor(product.nutritionGrade);
      let productName = product.name;

      if (!productName) {
        productName = "Unnamed product";
      }

      return `
        <article class="bg-white rounded-2xl shadow-md overflow-hidden">
          <div class="h-48 bg-gray-50 flex items-center justify-center">
            <img src="${escapeHTML(product.image || "")}" alt="${escapeHTML(productName)}" class="max-h-full object-contain">
          </div>
          <div class="p-4">
            <div class="flex justify-between gap-2">
              <h3 class="font-bold text-gray-900 line-clamp-2">${escapeHTML(productName)}</h3>
              <span class="w-8 h-8 rounded-lg bg-${gradeColor}-500 text-white uppercase flex items-center justify-center font-bold">${escapeHTML(product.nutritionGrade || "?")}</span>
            </div>
            <p class="text-sm text-gray-500 mt-1">${escapeHTML(product.brand || product.barcode || "")}</p>
            <div class="grid grid-cols-4 gap-1 text-center text-xs mt-4">
              <span><b>${Math.round(nutrients.calories || 0)}</b><br>kcal</span>
              <span><b>${this.round(nutrients.protein)}</b><br>protein</span>
              <span><b>${this.round(nutrients.carbs)}</b><br>carbs</span>
              <span><b>${this.round(nutrients.fat)}</b><br>fat</span>
            </div>
            <button class="add-product mt-4 w-full bg-emerald-600 text-white py-2 rounded-xl font-semibold" data-index="${index}">
              <i class="fa-solid fa-plus mr-2"></i>Add to Food Log
            </button>
          </div>
        </article>
      `;
    }).join("");

    productsGrid.innerHTML = productsHTML;

    document.querySelectorAll(".add-product").forEach((button) => {
      button.addEventListener("click", () => {
        const productIndex = Number(button.dataset.index);
        this.logProduct(products[productIndex]);
      });
    });

    this.bindGradeFilters();
  }

  bindGradeFilters() {
    document.querySelectorAll(".nutri-score-filter").forEach((button) => {
      button.onclick = () => {
        const grade = button.dataset.grade;

        if (grade) {
          this.state.productGrade = grade;
        } else {
          this.state.productGrade = "all";
        }

        this.renderProducts();
      };
    });
  }

  gradeColor(grade) {
    const colors = {
      a: "emerald",
      b: "lime",
      c: "yellow",
      d: "orange",
      e: "red"
    };

    if (colors[grade]) {
      return colors[grade];
    }

    return "gray";
  }

  round(value) {
    return Math.round((Number(value) || 0) * 10) / 10;
  }

  logProduct(product) {
    this.store.add({ type: "product", sourceId: product.barcode, name: product.name || "Product", image: product.image || "", nutrients: { calories: this.round(product.nutrients?.calories), protein: this.round(product.nutrients?.protein), carbs: this.round(product.nutrients?.carbs), fat: this.round(product.nutrients?.fat) } });
    toast(`${product.name || "Product"} added to today's log`);
  }

  renderFoodLog() {
    const items = this.store.today();
    document.querySelector("#foodlog-date").textContent = new Intl.DateTimeFormat("en-US", { weekday: "long", month: "short", day: "numeric" }).format(new Date());
    const totals = {
      calories: 0,
      protein: 0,
      carbs: 0,
      fat: 0
    };

    items.forEach((item) => {
      totals.calories += Number(item.nutrients.calories) || 0;
      totals.protein += Number(item.nutrients.protein) || 0;
      totals.carbs += Number(item.nutrients.carbs) || 0;
      totals.fat += Number(item.nutrients.fat) || 0;
    });

    const summaryGrid = document.querySelector("#foodlog-today-section > div.grid");
    const summaryItems = [
      { name: "Calories", key: "calories", goal: 2000, unit: "kcal", color: "emerald" },
      { name: "Protein", key: "protein", goal: 50, unit: "g", color: "blue" },
      { name: "Carbs", key: "carbs", goal: 250, unit: "g", color: "orange" },
      { name: "Fat", key: "fat", goal: 65, unit: "g", color: "purple" }
    ];

    summaryGrid.innerHTML = summaryItems.map((summaryItem) => {
      const value = Math.round(totals[summaryItem.key]);
      const percent = Math.min(100, Math.round(value / summaryItem.goal * 100));

      return `
        <div class="bg-gray-50 rounded-xl p-4">
          <div class="flex items-center justify-between mb-2">
            <span class="text-sm font-semibold text-gray-700">${summaryItem.name}</span>
            <span class="text-sm font-bold text-${summaryItem.color}-600">${percent}%</span>
          </div>
          <div class="w-full bg-gray-200 rounded-full h-2.5">
            <div class="bg-${summaryItem.color}-500 h-2.5 rounded-full" style="width: ${percent}%"></div>
          </div>
          <div class="flex items-center justify-between mt-2">
            <span class="text-sm font-bold text-${summaryItem.color}-600">${value} ${summaryItem.unit}</span>
            <span class="text-sm text-gray-400">/ ${summaryItem.goal} ${summaryItem.unit}</span>
          </div>
        </div>
      `;
    }).join("");

    const heading = document.querySelector("#foodlog-today-section h4");

    if (heading) {
      heading.textContent = `Logged Items (${items.length})`;
    }

    const clearButton = document.querySelector("#clear-foodlog");

    if (items.length === 0) {
      clearButton.style.display = "none";
    } else {
      clearButton.style.display = "block";
    }
    if (items.length === 0) {
      document.querySelector("#logged-items-list").innerHTML = `
        <div class="text-center py-16 text-gray-500">
          <div class="w-20 h-20 bg-gray-100 rounded-full flex items-center justify-center mx-auto mb-5">
            <i class="fa-solid fa-utensils text-gray-300 text-3xl"></i>
          </div>
          <p class="font-semibold text-lg">No food logged today</p>
          <p class="text-sm text-gray-400 mt-2">
            Start tracking your nutrition by logging meals or scanning products
          </p>
          <div class="flex items-center justify-center gap-3 mt-5">
            <button id="browse-recipes-btn" class="px-5 py-2.5 bg-emerald-600 text-white rounded-lg font-semibold">
              <i class="fa-solid fa-plus mr-2"></i>Browse Recipes
            </button>
            <button id="scan-product-btn" class="px-5 py-2.5 bg-blue-600 text-white rounded-lg font-semibold">
              <i class="fa-solid fa-barcode mr-2"></i>Scan Product
            </button>
          </div>
        </div>
      `;

      const browseRecipesButton = document.querySelector("#browse-recipes-btn");
      const scanProductButton = document.querySelector("#scan-product-btn");

      browseRecipesButton.addEventListener("click", () => {
        this.navigate("meals");
      });

      scanProductButton.addEventListener("click", () => {
        this.navigate("products");
      });
    } else {
      document.querySelector("#logged-items-list").innerHTML = items.map((item) => {
        return `<div class="flex items-center gap-4 p-3 bg-gray-50 rounded-xl"><div class="w-12 h-12 rounded-lg bg-white overflow-hidden shrink-0"><img src="${escapeHTML(item.image || "")}" alt="" class="w-full h-full object-cover" onerror="this.style.display='none'"></div><div class="min-w-0 flex-1"><p class="font-semibold text-gray-900 truncate">${escapeHTML(item.name)}</p><p class="text-xs text-gray-500">${Math.round(item.nutrients?.calories || 0)} kcal · ${this.round(item.nutrients?.protein)}g protein · ${this.round(item.nutrients?.carbs)}g carbs · ${this.round(item.nutrients?.fat)}g fat</p></div><button class="delete-log text-red-500 hover:bg-red-50 w-9 h-9 rounded-lg" data-id="${escapeHTML(item.logId)}"><i class="fa-solid fa-trash"></i></button></div>`;
      }).join("");
    }
    document.querySelectorAll(".delete-log").forEach((button) => button.addEventListener("click", () => { this.store.remove(button.dataset.id); this.renderFoodLog(); }));
    this.renderWeeklyChart();

    const quickActions = document.querySelector("#foodlog-section .grid.grid-cols-1.md\\:grid-cols-3");

    if (quickActions) {
      quickActions.style.display = "none";
    }
  }

  renderWeeklyChart() {
    const weeklyChart = document.querySelector("#weekly-chart");
    const days = [];
    const all = this.store.read();
    let index = 0;

    while (index < 7) {
      const day = new Date();
      day.setDate(day.getDate() - (6 - index));
      days.push(day);
      index++;
    }

    let totalCalories = 0;
    let totalItems = 0;

    const daysHTML = days.map((day) => {
      const dateKey = this.store.dateKey(day);
      const dayItems = all.filter((item) => {
        const itemDate = new Date(item.loggedAt);
        return this.store.dateKey(itemDate) === dateKey;
      });

      let calories = 0;

      dayItems.forEach((item) => {
        calories += Number(item.nutrients.calories) || 0;
      });

      totalCalories += calories;
      totalItems += dayItems.length;

      let backgroundClass = "";

      if (dateKey === this.store.dateKey(new Date())) {
        backgroundClass = "bg-indigo-100";
      }

      return `
        <div class="rounded-xl p-3 text-center ${backgroundClass}">
          <p class="text-sm text-gray-500">${day.toLocaleDateString("en-US", { weekday: "short" })}</p>
          <p class="font-bold text-gray-900">${day.getDate()}</p>
          <p class="text-xl font-bold text-gray-300 mt-3">${Math.round(calories)}</p>
          <p class="text-xs text-gray-300">kcal</p>
        </div>
      `;
    }).join("");

    weeklyChart.className = "bg-white";
    weeklyChart.innerHTML = `
      <div class="grid grid-cols-7 gap-3">
        ${daysHTML}
      </div>
      <div class="grid grid-cols-1 md:grid-cols-3 gap-4 mt-6">
        <div class="border-2 border-gray-200 rounded-xl p-4 flex items-center gap-4">
          <div class="w-12 h-12 bg-emerald-100 text-emerald-600 rounded-xl flex items-center justify-center"><i class="fa-solid fa-chart-line"></i></div>
          <div><p class="text-sm text-gray-500">Weekly Average</p><p class="text-xl font-bold">${Math.round(totalCalories / 7)} kcal</p></div>
        </div>
        <div class="border-2 border-gray-200 rounded-xl p-4 flex items-center gap-4">
          <div class="w-12 h-12 bg-blue-100 text-blue-600 rounded-xl flex items-center justify-center"><i class="fa-solid fa-utensils"></i></div>
          <div><p class="text-sm text-gray-500">Total Items This Week</p><p class="text-xl font-bold">${totalItems} items</p></div>
        </div>
        <div class="border-2 border-gray-200 rounded-xl p-4 flex items-center gap-4">
          <div class="w-12 h-12 bg-purple-100 text-purple-600 rounded-xl flex items-center justify-center"><i class="fa-solid fa-bullseye"></i></div>
          <div><p class="text-sm text-gray-500">Days On Goal</p><p class="text-xl font-bold">0 / 7</p></div>
        </div>
      </div>
    `;
  }

  clearFoodLog() {
    const confirmClear = window.Swal ? Swal.fire({ title: "Clear today's food log?", text: "This cannot be undone.", icon: "warning", showCancelButton: true, confirmButtonColor: "#ef4444", confirmButtonText: "Clear All" }).then((result) => result.isConfirmed) : Promise.resolve(confirm("Clear today's food log?"));
    confirmClear.then((approved) => { if (approved) { this.store.clearToday(); this.renderFoodLog(); toast("Today's food log cleared"); } });
  }

}

document.addEventListener("DOMContentLoaded", () => new NutriPlanApp().init());
