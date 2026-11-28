(() => {
  const $ = (id) => document.getElementById(id);
  let apiKey = "";
  let apiBase = "https://api.openai.com/v1";
  let model = "gpt-4o-mini";
  let items = [];
  let photos = [];

  const setStatus = (id, message, error = false) => {
    const el = $(id); el.textContent = message; el.classList.toggle("error", error);
  };
  const cleanBase = (value) => value.trim().replace(/\/+$/, "");
  const escapeHtml = (value) => String(value).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));

  function showApp() {
    $("setupPanel").classList.add("hidden");
    $("appPanel").classList.remove("hidden");
    $("setupNotice").classList.add("hidden");
  }
  function applySettings(base, modelName, key) {
    apiBase = cleanBase(base);
    model = modelName.trim();
    if (key) apiKey = key.trim();
    if (!apiKey) throw new Error("Please enter an API key.");
    if (!apiBase || !model) throw new Error("API base URL and model are required.");
    showApp();
  }
  async function callModel(messages, options = {}) {
    if (!apiKey) throw new Error("Add your API key in AI settings first.");
    const response = await fetch(apiBase + "/chat/completions", {
      method: "POST",
      headers: {"Content-Type":"application/json","Authorization":"Bearer " + apiKey},
      body: JSON.stringify({model, messages, temperature:0, ...(options.json ? {response_format:{type:"json_object"}} : {})})
    });
    const raw = await response.text();
    let data;
    try { data = JSON.parse(raw); } catch { throw new Error("The API returned an unreadable response (" + response.status + ")."); }
    if (!response.ok) throw new Error(data.error?.message || "API request failed (" + response.status + ").");
    const content = data.choices?.[0]?.message?.content;
    if (!content) throw new Error("The model returned an empty response.");
    return content;
  }
  function parseJson(content) {
    const cleaned = content.trim().replace(/^\`\`\`(?:json)?\s*/i,"").replace(/\s*\`\`\`$/,"");
    return JSON.parse(cleaned);
  }
  function renderItems() {
    const list = $("itemList");
    if (!items.length) list.innerHTML = '<li class="empty-state">No items yet. Import an order or add an item above.</li>';
    else list.innerHTML = items.map((item, index) => `<li class="item-row ${item.checked ? "checked" : ""}">
      <input type="checkbox" data-check="${index}" ${item.checked ? "checked" : ""} aria-label="Mark ${escapeHtml(item.name)} as received">
      <span class="item-name">${escapeHtml(item.name)}${item.quantity ? ` <span class="hint">· ${escapeHtml(item.quantity)}</span>` : ""}</span>
      <button class="remove-item" data-remove="${index}" aria-label="Remove ${escapeHtml(item.name)}">×</button>
    </li>`).join("");
    list.querySelectorAll("[data-check]").forEach(el => el.addEventListener("change", () => { items[+el.dataset.check].checked = el.checked; renderItems(); }));
    list.querySelectorAll("[data-remove]").forEach(el => el.addEventListener("click", () => { items.splice(+el.dataset.remove,1); renderItems(); }));
    const checked = items.filter(x => x.checked).length;
    $("progressText").textContent = checked + " of " + items.length + " checked";
    $("progressBar").style.width = (items.length ? checked / items.length * 100 : 0) + "%";
    $("copyMissingButton").disabled = !items.some(x => !x.checked);
  }
  $("settingsForm").addEventListener("submit", e => {
    e.preventDefault();
    try { applySettings($("apiBase").value, $("modelName").value, $("apiKey").value); $("apiKey").value = ""; }
    catch (err) { $("setupNotice").textContent = err.message; $("setupNotice").classList.remove("hidden"); }
  });
  $("settingsButton").addEventListener("click", openSettings);
  $("changeSettingsButton").addEventListener("click", openSettings);
  function openSettings() {
    $("dialogApiBase").value = apiBase; $("dialogModelName").value = model; $("dialogApiKey").value = "";
    $("settingsDialog").showModal();
  }
  $("closeSettings").addEventListener("click", () => $("settingsDialog").close());
  $("dialogSettingsForm").addEventListener("submit", e => {
    e.preventDefault();
    try { applySettings($("dialogApiBase").value, $("dialogModelName").value, $("dialogApiKey").value); $("settingsDialog").close(); }
    catch (err) { alert(err.message); }
  });

  $("extractButton").addEventListener("click", async () => {
    const order = $("orderText").value.trim();
    if (!order) return setStatus("extractStatus","Paste your order confirmation first.",true);
    $("extractButton").disabled = true; setStatus("extractStatus","Reading your order…");
    try {
      const content = await callModel([
        {role:"system",content:"Extract grocery products from the order text. Ignore totals, fees, promotions, delivery details and non-product text. Preserve product names, variants, pack sizes and quantities. Do not invent items. Return only JSON with shape {\"items\":[{\"name\":string,\"quantity\":string}]}."},
        {role:"user",content:order}
      ],{json:true});
      const parsed = parseJson(content);
      if (!Array.isArray(parsed.items)) throw new Error("The model response did not contain an item list.");
      items = parsed.items.filter(x => x && typeof x.name === "string" && x.name.trim()).map(x => ({name:x.name.trim(),quantity:String(x.quantity || "").trim(),checked:false}));
      renderItems(); setStatus("extractStatus",items.length + " items added to your checklist.");
    } catch(err) { setStatus("extractStatus",err.message + (err.message.toLowerCase().includes("fetch") ? " Check the API URL and whether your provider allows browser CORS requests." : ""),true); }
    finally { $("extractButton").disabled = false; }
  });
  $("clearOrderButton").addEventListener("click", () => { $("orderText").value = ""; setStatus("extractStatus",""); });
  $("addItemForm").addEventListener("submit", e => {
    e.preventDefault(); const name = $("newItem").value.trim(); if (!name) return;
    items.push({name,quantity:"",checked:false}); $("newItem").value = ""; renderItems();
  });
  $("copyMissingButton").addEventListener("click", async () => {
    const missing = items.filter(x => !x.checked).map(x => "• " + x.name + (x.quantity ? " (" + x.quantity + ")" : "")).join("\n");
    try { await navigator.clipboard.writeText(missing); setStatus("photoStatus","Missing-items list copied."); }
    catch { setStatus("photoStatus",missing || "No missing items.",false); }
  });
  $("resetButton").addEventListener("click", () => { if (confirm("Clear the entire checklist?")) { items=[]; renderItems(); setStatus("extractStatus",""); setStatus("photoStatus",""); } });

  $("deliveryPhotos").addEventListener("change", e => {
    photos = Array.from(e.target.files || []);
    $("photoPreview").innerHTML = "";
    if (photos.length > 8) { photos=[]; e.target.value=""; return setStatus("photoStatus","Please choose no more than 8 photos.",true); }
    for (const file of photos) {
      if (!["image/jpeg","image/png","image/webp"].includes(file.type) || file.size > 12*1024*1024) {
        photos=[]; e.target.value=""; $("photoPreview").innerHTML=""; $("checkPhotosButton").disabled=true;
        return setStatus("photoStatus","Use JPG, PNG or WEBP photos up to 12 MB each.",true);
      }
      const img=document.createElement("img"); img.className="photo-thumb"; img.alt="Selected delivery photo"; img.src=URL.createObjectURL(file); $("photoPreview").appendChild(img);
    }
    $("checkPhotosButton").disabled = !photos.length || !items.length;
    setStatus("photoStatus",photos.length ? photos.length + " photo(s) ready." : "");
  });
  $("checkPhotosButton").addEventListener("click", async () => {
    if (!items.length || !photos.length) return;
    $("checkPhotosButton").disabled=true; setStatus("photoStatus","Inspecting photos carefully…");
    try {
      const imageParts = await Promise.all(photos.map(file => new Promise((resolve,reject) => {
        const reader=new FileReader(); reader.onload=()=>resolve({type:"image_url",image_url:{url:reader.result}}); reader.onerror=()=>reject(new Error("Could not read one of the photos.")); reader.readAsDataURL(file);
      })));
      const candidates = items.filter(x => !x.checked).map((x,i)=>({id:i,name:x.name,quantity:x.quantity}));
      if (!candidates.length) return setStatus("photoStatus","Everything is already checked.");
      const prompt = "You are checking grocery delivery photos against an order. Only identify a product when its identity is visually unmistakable. Similar packaging, partial views, reflections, or merely plausible matches are NOT enough. Never infer an item from another item. Only return matches with confidence at least 0.98. When quantity cannot be verified, do not claim the full quantity arrived. Return JSON only: {\"matches\":[{\"id\":number,\"confidence\":number,\"evidence\":string}]}. Candidate items: " + JSON.stringify(candidates);
      const content=await callModel([{role:"user",content:[{type:"text",text:prompt},...imageParts]}],{json:true});
      const result=parseJson(content);
      let marked=0;
      for (const match of (Array.isArray(result.matches)?result.matches:[])) {
        const index=Number(match.id);
        if (Number.isInteger(index) && candidates[index] && Number(match.confidence)>=0.98) {
          const targetName=candidates[index].name;
          const target=items.find(x=>!x.checked && x.name===targetName);
          if (target) { target.checked=true; marked++; }
        }
      }
      renderItems();
      setStatus("photoStatus",marked ? marked + " item(s) marked as received. Please review the list." : "No items were clear enough to mark automatically. You can check items manually.");
    } catch(err) { setStatus("photoStatus",err.message + (err.message.toLowerCase().includes("fetch") ? " Check your provider's browser CORS support." : ""),true); }
    finally { $("checkPhotosButton").disabled = !photos.length || !items.length; }
  });
  renderItems();
})();