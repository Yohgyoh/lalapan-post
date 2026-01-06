import { useState, useRef, useEffect } from "react";
import { Mic, ChefHat } from "lucide-react";

// ===== TYPES =====
interface Item {
  name: string;
  qty: number;
  price: number;
}

interface Order {
  id: number;
  name: string;
  type: string;
  items: Item[];
  total: number;
}

// ===== SPEECH RECOGNITION SETUP =====
const SpeechRecognitionCtor: any =
  typeof window !== "undefined"
    ? (window as any).SpeechRecognition ||
      (window as any).webkitSpeechRecognition
    : null;

// ===== PARSING LOGIC =====
const processVoiceInput = (text: string): Order | null => {
  const lowerText = text.toLowerCase();
  const words = lowerText.split(" ");

  // 1. NAME: First word
  const name = words[0].charAt(0).toUpperCase() + words[0].slice(1);

  // 2. TYPE
  let type = "DINE IN 🟢";
  if (["bungkus", "bawa", "pulang", "take"].some((k) => lowerText.includes(k)))
    type = "TAKE AWAY 🔴";
  else if (
    ["makan", "sini", "nyam", "neng", "dine"].some((k) => lowerText.includes(k))
  )
    type = "DINE IN 🟢";

  // 3. REAL MENU DATABASE
  // Keys must be lowercase.
  // We use specific keywords that crew might say.
  const MENU_DB: Record<string, number> = {
    // --- NASI TEMPONG SERIES ---
    "tempong ayam crispy": 10000,
    "tempong ayam goreng": 10000,
    "tempong lele": 10000,
    "tempong nila": 17000,
    "tempong kulit": 10000,
    "tempong usus": 10000,
    "tempong ati": 10000, // covers ati ampela
    "tempong ampela": 10000,
    "tempong paru": 10000,

    // --- BAKARAN KHUSUS ---
    "ayam bakar": 12000,
    "kulit bakar": 5000,
    "tahu bakar": 3000,
    "tempe bakar": 3000,
    "nila bakar": 15000,

    // --- ALACARTE / SATUAN ---
    "nasi uduk": 4000,
    "nasi putih": 2000,
    nasi: 2000, // fallback if just "nasi"
    "ayam goreng": 10000,
    "bebek goreng": 10000, // mapped from input
    bebek: 10000,
    "lele goreng": 8000,
    lele: 8000,
    "nila goreng": 13000,
    nila: 13000,

    // --- SATE-SATEAN (2000) ---
    "sate kulit": 2000,
    "sate usus": 2000,
    "sate ati": 2000,
    "sate ampela": 2000,
    "sate jantung": 2000,
    "sate paru": 2000,
    kepala: 2000,
    "ikan asin": 2000,

    // --- EXTRAS ---
    "extra sambal": 1000,

    terong: 2000,
    tempe: 2000,
    tahu: 2000,
    teh: 4000, // Standard price assumption (not in list but needed)
    jeruk: 5000, // Standard price assumption
  };

  const NUM_MAP: Record<string, number> = {
    satu: 1,
    dua: 2,
    tiga: 3,
    empat: 4,
    lima: 5,
    enam: 6,
    tujuh: 7,
    delapan: 8,
    sembilan: 9,
    sepuluh: 10,
  };

  let items: Item[] = [];
  let total = 0;

  // CRITICAL: Sort keys by length descending to match "Tempong Ayam Goreng" before "Ayam Goreng"
  const sortedKeys = Object.keys(MENU_DB).sort((a, b) => b.length - a.length);

  let tempText = lowerText;

  sortedKeys.forEach((key) => {
    if (tempText.includes(key)) {
      let qty = 1;
      const keyWords = key.split(" ");
      const firstKeyWord = keyWords[0];
      const keyIndex = words.indexOf(firstKeyWord);

      if (keyIndex > -1) {
        const neighbors = [
          words[keyIndex - 1],
          words[keyIndex + keyWords.length],
        ];
        neighbors.forEach((w) => {
          if (!w) return;
          if (!isNaN(Number(w))) qty = parseInt(w);
          if (NUM_MAP[w]) qty = NUM_MAP[w];
        });
      }

      const sub = MENU_DB[key] * qty;
      items.push({ name: key.toUpperCase(), qty, price: sub });
      total += sub;

      // Remove this key from tempText so strictly overlapping shorter keys don't trigger
      tempText = tempText.replace(key, "");
    }
  });

  if (items.length === 0) return null;
  return { id: Date.now(), name, type, items, total };
};

// ===== MAIN APP =====
function App() {
  const [activeTab, setActiveTab] = useState<"input" | "kitchen">("input");
  const [orders, setOrders] = useState<Order[]>([]);
  const [transcript, setTranscript] = useState("");
  const [isRecording, setIsRecording] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const recognitionRef = useRef<any>(null);
  const retryCountRef = useRef(0);
  const lastProcessedIndexRef = useRef(-1);
  const transcriptRef = useRef("");
  const MAX_RETRIES = 3;

  const STORAGE_KEY = "pecel-ai-orders";

  // ===== LOAD ORDERS FROM LOCALSTORAGE =====
  useEffect(() => {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      try {
        setOrders(JSON.parse(saved));
      } catch (err) {
        console.error("Failed to load orders:", err);
      }
    }
  }, []);

  // ===== PERSIST ORDERS TO LOCALSTORAGE =====
  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(orders));
  }, [orders]);

  // ===== CLEANUP ON UNMOUNT =====
  useEffect(() => {
    return () => {
      if (recognitionRef.current) {
        recognitionRef.current.stop();
      }
    };
  }, []);

  // ===== START RECORDING =====
  const startRecording = () => {
    if (!SpeechRecognitionCtor) {
      setError(
        "Browser tidak support Speech Recognition. Gunakan Chrome/Edge/Safari."
      );
      return;
    }

    try {
      const recognition = new SpeechRecognitionCtor();
      recognition.lang = "id-ID";
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.maxAlternatives = 1;

      recognition.onstart = () => {
        setIsRecording(true);
        setError(null);
        setTranscript("");
        lastProcessedIndexRef.current = -1;
        console.log("🎤 Recording started...");
      };

      recognition.onresult = (event: any) => {
        let finalTranscript = "";

        for (let i = event.resultIndex; i < event.results.length; i++) {
          const transcript = event.results[i][0].transcript;
          if (event.results[i].isFinal) {
            if (i > lastProcessedIndexRef.current) {
              finalTranscript += transcript + " ";
              lastProcessedIndexRef.current = i;
            }
          }
        }

        if (finalTranscript.trim()) {
          setTranscript((prev) => {
            const combined = (prev + " " + finalTranscript).trim();
            transcriptRef.current = combined;
            console.log("✅ Final:", finalTranscript.trim());
            return combined;
          });
        }
      };

      recognition.onerror = (event: any) => {
        console.error("🎤 Error:", event.error);

        if (event.error === "no-speech") {
          console.log("Waiting for speech...");
          return;
        }

        if (event.error === "network") {
          if (retryCountRef.current < MAX_RETRIES) {
            retryCountRef.current++;
            console.log(
              `Retrying... (${retryCountRef.current}/${MAX_RETRIES})`
            );
            setError(
              `Network error. Retrying (${retryCountRef.current}/${MAX_RETRIES})...`
            );
            setTimeout(() => {
              try {
                recognition.start();
              } catch (e) {
                console.error("Retry failed:", e);
              }
            }, 1000);
          } else {
            setError("❌ Network error. Check your connection.");
            setIsRecording(false);
          }
        } else {
          setError(`❌ Error: ${event.error}`);
          setIsRecording(false);
        }
      };

      recognition.onend = () => {
        console.log("🎤 Recording ended");
        if (isRecording) {
          setTimeout(() => {
            try {
              recognition.start();
              console.log("✅ Listening resumed");
            } catch (e) {
              console.error("Could not restart:", e);
              setIsRecording(false);
            }
          }, 100);
        } else {
          setIsRecording(false);
        }
      };

      recognition.start();
      recognitionRef.current = recognition;
    } catch (err) {
      console.error("Failed to start recording:", err);
      setError("❌ Microphone tidak bisa diakses.");
      setIsRecording(false);
    }
  };

  // ===== STOP RECORDING =====
  const stopRecording = () => {
    try {
      if (recognitionRef.current) {
        recognitionRef.current.stop();
        recognitionRef.current = null;
      }
    } catch (err) {
      console.error("Error stopping:", err);
    }
    setIsRecording(false);
  };

  // ===== TOGGLE RECORDING =====
  const handleToggleMic = () => {
    if (isRecording) {
      stopRecording();
      // Allow a brief moment for any final results to arrive before parsing
      setTimeout(() => {
        const text = (transcriptRef.current || transcript).trim();
        if (text) {
          const order = processVoiceInput(text);
          if (order) {
            setOrders((prev) => [...prev, order]);
            setTranscript("");
            transcriptRef.current = "";
            setActiveTab("kitchen");
            setError(null);
          } else {
            setError(
              "❌ No menu items detected. Try: 'Budi dua ayam satu nasi'"
            );
          }
        } else {
          setError("❌ No speech detected.");
        }
      }, 200);
    } else {
      retryCountRef.current = 0;
      startRecording();
    }
  };

  // ===== REMOVE ORDER =====
  const removeOrder = (id: number) => {
    setOrders((prev) => prev.filter((o) => o.id !== id));
  };

  // ===== CLEAR TRANSCRIPT =====
  const clearTranscript = () => {
    setTranscript("");
    setError(null);
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900">
      {/* HEADER */}
      <div className="bg-slate-950/50 border-b border-slate-700 backdrop-blur">
        <div className="max-w-7xl mx-auto px-6 py-6">
          <h1 className="text-4xl font-black text-transparent bg-clip-text bg-gradient-to-r from-orange-400 to-red-500 mb-6">
            🍗 Pecel AI POS
          </h1>

          {/* TABS */}
          <div className="flex gap-4">
            <button
              onClick={() => setActiveTab("input")}
              className={`px-6 py-3 rounded-lg font-bold text-lg transition-all ${
                activeTab === "input"
                  ? "bg-orange-500 text-white shadow-lg shadow-orange-500/50"
                  : "bg-slate-800 text-slate-300 hover:bg-slate-700"
              }`}
            >
              🎤 INPUT ORDER
            </button>
            <button
              onClick={() => setActiveTab("kitchen")}
              className={`px-6 py-3 rounded-lg font-bold text-lg transition-all ${
                activeTab === "kitchen"
                  ? "bg-blue-500 text-white shadow-lg shadow-blue-500/50"
                  : "bg-slate-800 text-slate-300 hover:bg-slate-700"
              }`}
            >
              👨‍🍳 DAPUR ({orders.length})
            </button>
          </div>
        </div>
      </div>

      {/* CONTENT */}
      <div className="max-w-7xl mx-auto px-6 py-8">
        {/* TAB 1: INPUT ORDER */}
        {activeTab === "input" && (
          <div className="space-y-8">
            {/* MIC BUTTON */}
            <div className="flex justify-center">
              <button
                onClick={handleToggleMic}
                className={`relative flex h-48 w-48 items-center justify-center rounded-full border-4 transition-all duration-300 transform hover:scale-105 active:scale-95 ${
                  isRecording
                    ? "border-red-500 bg-red-500/20 shadow-2xl shadow-red-500/50 animate-pulse"
                    : "border-orange-500 bg-orange-500/20 shadow-2xl shadow-orange-500/30 hover:bg-orange-500/30"
                }`}
              >
                {isRecording ? (
                  <>
                    <Mic size={80} className="text-red-400 animate-bounce" />
                    <div className="absolute inset-0 rounded-full border-4 border-red-400 animate-ping opacity-50" />
                  </>
                ) : (
                  <Mic size={80} className="text-orange-400" />
                )}
              </button>
            </div>

            {/* STATUS */}
            <div className="text-center">
              {isRecording ? (
                <div className="inline-flex items-center gap-3 px-6 py-3 rounded-full bg-red-500/20 text-red-400 border border-red-500/30">
                  <div className="h-3 w-3 rounded-full bg-red-400 animate-pulse" />
                  <span className="text-lg font-bold">🎤 LISTENING...</span>
                </div>
              ) : (
                <div className="text-slate-400 text-lg">
                  Click to start recording
                </div>
              )}
            </div>

            {/* TRANSCRIPT */}
            <div className="bg-slate-800/50 rounded-xl border border-slate-700 p-8">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-xl font-bold text-white">📝 Transcript</h2>
                {transcript && (
                  <button
                    onClick={clearTranscript}
                    className="px-3 py-1 rounded bg-slate-700 text-sm text-slate-300 hover:bg-slate-600 transition"
                  >
                    Clear
                  </button>
                )}
              </div>
              <div className="min-h-32 bg-slate-900/50 rounded-lg p-4 border border-slate-700 text-slate-100 text-lg leading-relaxed">
                {transcript || (
                  <span className="text-slate-500 italic">
                    Your speech will appear here...
                  </span>
                )}
              </div>
            </div>

            {/* ERROR MESSAGE */}
            {error && (
              <div className="bg-red-500/10 border border-red-500/30 rounded-lg p-4 text-red-400">
                {error}
              </div>
            )}

            {/* EXAMPLE */}
            <div className="bg-blue-500/10 border border-blue-500/30 rounded-lg p-6 text-blue-300">
              <p className="font-bold mb-2">💡 Example:</p>
              <p className="text-sm leading-relaxed">
                "Budi dua ayam satu nasi satu teh bungkus" → Name: Budi | Items:
                2x Ayam, 1x Nasi, 1x Teh | Type: TAKE AWAY
              </p>
            </div>
          </div>
        )}

        {/* TAB 2: KITCHEN DISPLAY */}
        {activeTab === "kitchen" && (
          <div>
            {orders.length === 0 ? (
              <div className="text-center py-20">
                <ChefHat size={80} className="mx-auto text-slate-600 mb-4" />
                <p className="text-2xl text-slate-400">No orders yet</p>
                <p className="text-slate-500 mt-2">
                  Tambah order dari tab INPUT
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {orders.map((order) => (
                  <div
                    key={order.id}
                    className="bg-slate-800/50 border-2 border-slate-700 rounded-xl overflow-hidden hover:border-slate-600 transition"
                  >
                    {/* CARD HEADER */}
                    <div className="bg-slate-900/50 p-4 border-b border-slate-700">
                      <div className="flex items-center justify-between mb-2">
                        <h3 className="text-3xl font-black text-orange-400">
                          {order.name}
                        </h3>
                        <div className="text-xs font-bold text-slate-400">
                          #{order.id}
                        </div>
                      </div>
                      <div
                        className={`inline-block px-3 py-1 rounded-full text-sm font-bold ${
                          order.type.includes("TAKE")
                            ? "bg-red-500/20 text-red-400"
                            : "bg-green-500/20 text-green-400"
                        }`}
                      >
                        {order.type}
                      </div>
                    </div>

                    {/* ITEMS */}
                    <div className="p-4 space-y-2">
                      {order.items.map((item, idx) => (
                        <div
                          key={idx}
                          className="flex justify-between items-center bg-slate-900/30 p-3 rounded text-sm"
                        >
                          <span className="font-semibold text-slate-100">
                            {item.qty}x {item.name}
                          </span>
                          <span className="text-orange-400 font-bold">
                            Rp{item.price.toLocaleString("id-ID")}
                          </span>
                        </div>
                      ))}
                    </div>

                    {/* TOTAL & BUTTON */}
                    <div className="bg-slate-900/50 p-4 border-t border-slate-700 space-y-3">
                      <div className="flex justify-between items-center">
                        <span className="text-slate-400 font-semibold">
                          Total:
                        </span>
                        <span className="text-2xl font-black text-orange-400">
                          Rp{order.total.toLocaleString("id-ID")}
                        </span>
                      </div>
                      <button
                        onClick={() => removeOrder(order.id)}
                        className="w-full bg-green-600 hover:bg-green-700 text-white font-bold py-3 rounded-lg transition transform active:scale-95"
                      >
                        ✅ SELESAI
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export default App;
