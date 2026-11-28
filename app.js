(() => {
  const $ = (id) => document.getElementById(id);
  let apiKey = "";
  let apiBase = "https://vibecoding-ai-api.copileo.workers.dev/v1";
  let model = "gpt-4o-mini";
  let items = [];
  let photos = [];
  const KEY_STORAGE = "groceriescheck.apiKey";
  const BASE_STORAGE = "groceriescheck.apiBase";
  const MODEL_STORAGE = "groceriescheck.model";
  function rememberSettings(remember) {
    try {
      if (remember) {
        localStorage.setItem(KEY_STORAGE, apiKey);
        localStorage.setItem(BASE_STORAGE, apiBase);
        localStorage.setItem(MODEL_STORAGE, model);
      } else {
        localStorage.removeItem(KEY_STORAGE);
        localStorage.removeItem(BASE_STORAGE);
        localStorage.removeItem(MODEL_STORAGE);
      }
    } catch { throw new Error("Could not save settings in this browser. Check private-browsing or storage settings."); }
  }
  function restoreSettings() {
    try {
      const savedKey = localStorage.getItem(KEY_STORAGE);
      if (!savedKey) return;
      apiKey = savedKey;
      apiBase = localStorage.getItem(BASE_STORAGE) || apiBase;
      if (apiBase === "https://vibecoding-ai-api.copileo.workers.dev") {
        apiBase += "/v1";
        localStorage.setItem(BASE_STORAGE, apiBase);
      }
      model = localStorage.getItem(MODEL_STORAGE) || model;
      $("apiBase").value = apiBase;
      $("modelName").value = model;
      $("rememberApiKey").checked = true;
      showApp();
    } catch { /* Browser storage may be unavailable; session-only setup still works. */ }
  }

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

  let mediaRecorder = null;
  let recordingStream = null;
  let audioChunks = [];
  async function transcribeVoiceNote(blob, mimeType) {
    if (!apiKey) throw new Error("Add your API key in AI settings first.");
    if (blob.size > 25 * 1024 * 1024) throw new Error("That recording is over 25 MB. Please record a shorter note.");
    const extension = mimeType.includes("mp4") ? "mp4" : mimeType.includes("ogg") ? "ogg" : mimeType.includes("wav") ? "wav" : "webm";
    const form = new FormData();
    form.append("file", new File([blob], "grocery-voice-note." + extension, {type:mimeType || "audio/webm"}));
    form.append("model", "gpt-4o-mini-transcribe");
    const response = await fetch(apiBase + "/audio/transcriptions", {
      method:"POST",
      headers:{"Authorization":"Bearer " + apiKey},
      body:form
    });
    const raw = await response.text();
    let data;
    try { data = JSON.parse(raw); } catch { throw new Error("The transcription API returned an unreadable response (" + response.status + ")."); }
    if (!response.ok) throw new Error(data.error?.message || "Transcription failed (" + response.status + ").");
    if (!data.text || !data.text.trim()) throw new Error("No speech was detected. Try recording again.");
    await checkVoiceItems(data.text.trim());
  }
  $("recordVoiceButton").addEventListener("click", async () => {
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      return setStatus("voiceStatus","Voice recording is not supported in this browser. Try the latest Safari or Chrome.",true);
    }
    try {
      recordingStream = await navigator.mediaDevices.getUserMedia({audio:true});
      const mimeType = ["audio/mp4","audio/webm;codecs=opus","audio/webm","audio/ogg;codecs=opus"].find(type => MediaRecorder.isTypeSupported(type)) || "";
      mediaRecorder = new MediaRecorder(recordingStream, mimeType ? {mimeType} : undefined);
      audioChunks = [];
      mediaRecorder.addEventListener("dataavailable", event => { if (event.data.size) audioChunks.push(event.data); });
      mediaRecorder.addEventListener("stop", async () => {
        const blob = new Blob(audioChunks, {type:mediaRecorder.mimeType || "audio/webm"});
        recordingStream?.getTracks().forEach(track => track.stop());
        recordingStream = null;
        $("recordVoiceButton").disabled = false;
        $("stopVoiceButton").disabled = true;
        setStatus("voiceStatus","Transcribing your voice note…");
        try { await transcribeVoiceNote(blob, blob.type); }
        catch(err) { setStatus("voiceStatus",err.message + (err.message.toLowerCase().includes("fetch") ? " Check that your provider supports audio transcription and browser CORS." : ""),true); }
      });
      mediaRecorder.start();
      $("recordVoiceButton").disabled = true;
      $("stopVoiceButton").disabled = false;
      setStatus("voiceStatus","Recording… speak your grocery list, then tap “Stop & transcribe”.");
    } catch(err) {
      recordingStream?.getTracks().forEach(track => track.stop());
      recordingStream = null;
      setStatus("voiceStatus",err.name === "NotAllowedError" ? "Microphone permission was denied. Allow microphone access in your browser settings." : err.message,true);
    }
  });
  $("stopVoiceButton").addEventListener("click", () => {
    if (mediaRecorder && mediaRecorder.state !== "inactive") mediaRecorder.stop();
  });

  async function checkVoiceItems(transcript) {
    if (!items.length) throw new Error("Import your order PDF and create a checklist first.");
    const candidates = items.map((item,id)=>({id,name:item.name,quantity:item.quantity,checked:item.checked}));
    const content = await callModel([
      {role:"system",content:"You are matching a spoken description of groceries that have arrived against an existing checklist. Only match items explicitly mentioned in the voice note. Do not infer or guess. Return JSON only as an object with a matches array; each entry must contain numeric id and confidence fields. Use confidence 1 only for an unmistakable explicit match; otherwise use a lower score."},
      {role:"user",content:"Voice note: "+transcript+"\nChecklist: "+JSON.stringify(candidates)}
    ],{json:true});
    const result=parseJson(content);
    let marked=0;
    for (const match of (Array.isArray(result.matches)?result.matches:[])) {
      const index=Number(match.id);
      if (Number.isInteger(index) && candidates[index] && Number(match.confidence)>=0.98 && !items[index].checked) {
        items[index].checked=true; marked++;
      }
    }
    renderItems();
    setStatus("voiceStatus",marked ? marked+" item(s) marked as received from your voice note. Please review the list." : "No items were clear enough to mark. You can check items manually.");
  }

  async function importOrderPdf(file) {
    if (!file) return;
    if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) throw new Error("Please choose a PDF file.");
    if (file.size > 25*1024*1024) throw new Error("PDF is over 25 MB. Please use a smaller file.");
    if (!window.pdfjsLib) throw new Error("The PDF reader could not load. Check your internet connection and refresh the page.");
    pdfjsLib.GlobalWorkerOptions.workerSrc = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
    setStatus("pdfStatus","Reading your PDF…");
    const pdf = await pdfjsLib.getDocument({data:await file.arrayBuffer()}).promise;
    if (pdf.numPages > 100) throw new Error("This PDF has more than 100 pages. Please split it into smaller files.");
    const pages=[];
    for (let pageNo=1; pageNo<=pdf.numPages; pageNo++) {
      const page=await pdf.getPage(pageNo);
      const content=await page.getTextContent();
      const lines=[];
      let lastY=null;
      for (const token of content.items) {
        if (!token.str) continue;
        const y=token.transform?.[5];
        if (lastY!==null && y!==undefined && Math.abs(y-lastY)>3) lines.push("\\n");
        lines.push(token.str);
        lines.push(" ");
        if (y!==undefined) lastY=y;
      }
      pages.push(lines.join(""));
    }
    const extracted=pages.join("\\n\\n").trim();
    if (extracted.length<30) throw new Error("No selectable text was found in this PDF. Please use Gmail's Print → Save as PDF option, rather than a scanned/image-only PDF.");
    $("orderText").value=extracted;
    setStatus("pdfStatus","PDF imported ("+pdf.numPages+" page"+(pdf.numPages===1?"":"s")+"). Review the text below, then create your checklist.");
  }
  $("orderPdf").addEventListener("change", async e => {
    try { await importOrderPdf(e.target.files?.[0]); }
    catch(err) { setStatus("pdfStatus",err.message,true); }
  });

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
    try { applySettings($("apiBase").value, $("modelName").value, $("apiKey").value); rememberSettings($("rememberApiKey").checked); $("apiKey").value = ""; }
    catch (err) { $("setupNotice").textContent = err.message; $("setupNotice").classList.remove("hidden"); }
  });
  $("settingsButton").addEventListener("click", openSettings);
  $("changeSettingsButton").addEventListener("click", openSettings);
  function openSettings() {
    $("dialogApiBase").value = apiBase; $("dialogModelName").value = model; $("dialogApiKey").value = "";
    $("dialogRememberApiKey").checked = !!localStorage.getItem(KEY_STORAGE);
    $("settingsDialog").showModal();
  }
  $("closeSettings").addEventListener("click", () => $("settingsDialog").close());
  $("dialogSettingsForm").addEventListener("submit", e => {
    e.preventDefault();
    try { applySettings($("dialogApiBase").value, $("dialogModelName").value, $("dialogApiKey").value); rememberSettings($("dialogRememberApiKey").checked); $("settingsDialog").close(); }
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
  restoreSettings();
})();