const fs=require('fs')
module.exports={
  art:fs.existsSync('inputs/bao-v1-art')?'inputs/bao-v1-art/':'../../bao-v1-art/',
  previous:fs.existsSync('inputs/couture')?'inputs/couture/':'../couture/'
}
