// Exportiert die Icon-Texturen aus den Spieldateien von Satisfactory als PNG (höchstens 128 px).
// Aufruf: iconx <Satisfactory-Ordner> <klassen.json> <Ausgabeordner>
// klassen.json kommt von docs-liste.py: ClassName → { "textur": "/Game/.../IconDesc_X_256", … }
// Die Engine-Version lässt sich mit UE_VERSION überschreiben (Standard GAME_UE5_6, Stand Satisfactory 1.2).
using System.Text.Json;
using CUE4Parse.Compression;
using CUE4Parse.FileProvider;
using CUE4Parse.UE4.Assets.Exports.Texture;
using CUE4Parse.UE4.Versions;
using CUE4Parse_Conversion.Options;
using CUE4Parse_Conversion.Textures;
using SixLabors.ImageSharp;

var spiel = args[0];
var liste = JsonSerializer.Deserialize<Dictionary<string, Dictionary<string, string>>>(File.ReadAllText(args[1]));
var aus = args[2];
Directory.CreateDirectory(aus);

// Die Paks sind mit Oodle komprimiert; CUE4Parse lädt die Bibliothek beim ersten Lauf herunter
var oodle = Path.Combine(AppContext.BaseDirectory, "liboodle-data-shared.so");
if (!File.Exists(oodle)) OodleHelper.DownloadOodleDll(ref oodle);
OodleHelper.Initialize(oodle);

var version = Enum.Parse<EGame>(Environment.GetEnvironmentVariable("UE_VERSION") ?? "GAME_UE5_6");
var provider = new DefaultFileProvider(Path.Combine(spiel, "FactoryGame/Content/Paks"), SearchOption.TopDirectoryOnly,
    new VersionContainer(version), StringComparer.OrdinalIgnoreCase);
provider.Initialize();
provider.Mount();
Console.WriteLine($"{provider.Files.Count} Dateien eingehängt ({version})");

int ok = 0, fehler = 0;
var index = new Dictionary<string, string>();
foreach (var (klasse, e) in liste)
{
    var pfad = e["textur"];
    if (string.IsNullOrEmpty(pfad)) continue; // nur ein Name (Meilenstein), kein Bild
    try
    {
        var tex = provider.LoadPackageObject<UTexture2D>(pfad + "." + pfad[(pfad.LastIndexOf('/') + 1)..]);
        var bild = TextureDecoder.Decode(tex, 128, new ExportOptions(), CancellationToken.None); // größte Mip-Stufe bis 128 px
        if (bild == null) { fehler++; continue; }
        var datei = $"spiel-{klasse}.png";
        using (var img = TextureEncoder.ToImage(bild)) img.SaveAsPng(Path.Combine(aus, datei));
        index[klasse] = datei;
        ok++;
    }
    catch (Exception ex)
    {
        if (fehler++ < 5) Console.WriteLine($"{klasse}: {ex.Message}");
    }
}
File.WriteAllText(Path.Combine(aus, "spiel-klassen.json"), JsonSerializer.Serialize(index));
Console.WriteLine($"{ok} Icons exportiert, {fehler} ohne Bild");
