// Exportiert die Icon-Texturen aus den Spieldateien von Satisfactory als PNG (höchstens 128 px).
// Aufruf: iconx <Satisfactory-Ordner> <klassen.json|-> <Ausgabeordner> [<Kartenordner>]
// Mit Kartenordner exportiert es dazu die Weltkarte des Spiels: eine Übersicht und 4 × 4 Kacheln in voller Auflösung.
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
using SixLabors.ImageSharp.Formats.Jpeg;
using SixLabors.ImageSharp.PixelFormats;
using SixLabors.ImageSharp.Processing;

var spiel = args[0];
var liste = args[1] == "-" ? new() : JsonSerializer.Deserialize<Dictionary<string, Dictionary<string, string>>>(File.ReadAllText(args[1]));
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

if (args.Length > 3) ExportiereKarte(provider, args[3]);

// Die Weltkarte liegt als 2 × 2 Teile (SlicedMap/Map_<Spalte>-<Zeile>) im Spiel. Zusammengesetzt wird sie
// als Übersicht (2048 px) und 4 × 4 Kacheln mit je 2048 px abgelegt; die Seite lädt Kacheln erst beim Hineinzoomen.
static void ExportiereKarte(DefaultFileProvider provider, string aus)
{
    Directory.CreateDirectory(aus);
    const string ordner = "/Game/FactoryGame/Interface/UI/Assets/MapTest/SlicedMap";
    Image<Rgba32> ganz = null;
    int teil = 0;
    for (int x = 0; x < 2; x++)
    for (int y = 0; y < 2; y++)
    {
        var name = $"Map_{x}-{y}";
        var tex = provider.LoadPackageObject<UTexture2D>($"{ordner}/{name}.{name}");
        var bild = TextureDecoder.Decode(tex, new ExportOptions(), CancellationToken.None);
        using var img = TextureEncoder.ToImage(bild).CloneAs<Rgba32>();
        teil = img.Width;
        ganz ??= new Image<Rgba32>(teil * 2, teil * 2);
        var ox = x * teil; var oy = y * teil;
        ganz.Mutate(c => c.DrawImage(img, new Point(ox, oy), 1f));
        Console.WriteLine($"{name}: {img.Width} x {img.Height}");
    }
    var jpeg = new JpegEncoder { Quality = 82 };
    var kachel = ganz.Width / 4;
    for (int x = 0; x < 4; x++)
    for (int y = 0; y < 4; y++)
    {
        var kx = x; var ky = y;
        using var k = ganz.Clone(c => c.Crop(new Rectangle(kx * kachel, ky * kachel, kachel, kachel)));
        k.SaveAsJpeg(Path.Combine(aus, $"kachel-{x}-{y}.jpg"), jpeg);
    }
    ganz.Mutate(c => c.Resize(2048, 2048));
    ganz.SaveAsJpeg(Path.Combine(aus, "uebersicht.jpg"), jpeg);
    File.WriteAllText(Path.Combine(aus, "karte.json"), JsonSerializer.Serialize(new { pixel = kachel * 4, kacheln = 4 }));
    Console.WriteLine($"Karte: {kachel * 4} px, 4 x 4 Kacheln");
}
